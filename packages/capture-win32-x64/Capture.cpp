// A single, calibrated Chromium HWND only. No monitor fallback or desktop reads.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <d3d11.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Metadata.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <cmath>
#include <string>
#include <string_view>
#include "Frames.h"

namespace capture = winrt::Windows::Graphics::Capture;
namespace dx = winrt::Windows::Graphics::DirectX;
using store::Bytes;
using store::require;
using winrt::check_hresult;
namespace fs = std::filesystem;
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;

namespace {
bool available() {
    try {
        return capture::GraphicsCaptureSession::IsSupported() &&
            winrt::Windows::Foundation::Metadata::ApiInformation::IsPropertyPresent(
                L"Windows.Graphics.Capture.GraphicsCaptureSession", L"IsCursorCaptureEnabled");
    } catch (...) { return false; }
}

int activeDisplays() {
    DWORD session = 0;
    if (!ProcessIdToSessionId(GetCurrentProcessId(), &session) || !session) return 0;
    HDESK desktop = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS);
    if (!desktop) return 0;
    CloseDesktop(desktop);
    return GetSystemMetrics(SM_CMONITORS);
}

// Subtract two readings of the same monotonic clock, then map to Unix
// milliseconds for the event timeline shared with Node and the browser.
double epochMs(int64_t ticks) {
    LARGE_INTEGER qpc{}, frequency{};
    QueryPerformanceFrequency(&frequency);
    QueryPerformanceCounter(&qpc);
    FILETIME fileTime{};
    GetSystemTimePreciseAsFileTime(&fileTime);
    ULARGE_INTEGER stamp{};
    stamp.LowPart = fileTime.dwLowDateTime;
    stamp.HighPart = fileTime.dwHighDateTime;
    return double(stamp.QuadPart - 116444736000000000ULL) / 10000.0 +
        double(ticks) / 10000.0 - double(qpc.QuadPart) * 1000.0 / frequency.QuadPart;
}

HWND findWindow(std::wstring_view id) {
    require(id.size() == 39 && id.substr(0,3) == L"WV-", "Bad calibration token");
    struct Search {
        std::wstring_view id;
        HWND found{};
        int count{};
    } search{id};
    EnumWindows([](HWND handle, LPARAM payload) -> BOOL {
        auto& s = *reinterpret_cast<Search*>(payload);
        wchar_t name[256]{};
        if (IsWindowVisible(handle) && !IsIconic(handle) &&
            GetClassNameW(handle, name, 256) && std::wstring_view{name} == L"Chrome_WidgetWin_1" &&
            GetWindowTextW(handle, name, 256) && std::wstring_view{name}.starts_with(s.id)) {
            s.found = handle;
            ++s.count;
        }
        return TRUE;
    }, reinterpret_cast<LPARAM>(&search));
    require(search.count == 1, "Expected one isolated Chromium window");
    return search.found;
}

struct Region { int left, top, width, height; };

class Device {
    winrt::com_ptr<ID3D11Device> device;
    winrt::com_ptr<ID3D11DeviceContext> context;
    winrt::com_ptr<ID3D11Texture2D> staging;
    int width = 0, height = 0;
public:
    dx::Direct3D11::IDirect3DDevice projected{nullptr};
    Device() {
        check_hresult(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
            D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION,
            device.put(), nullptr, context.put()));
        auto dxgi = device.as<IDXGIDevice>();
        winrt::com_ptr<::IInspectable> inspectable;
        check_hresult(CreateDirect3D11DeviceFromDXGIDevice(dxgi.get(), inspectable.put()));
        projected = inspectable.as<dx::Direct3D11::IDirect3DDevice>();
    }

    Bytes pixels(const capture::Direct3D11CaptureFrame& frame, const Region& area) {
        const auto bounds = frame.ContentSize();
        require(area.left >= 0 && area.top >= 0 && area.left + area.width <= bounds.Width &&
            area.top + area.height <= bounds.Height, "Window smaller than calibrated crop");
        auto access = frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
        winrt::com_ptr<ID3D11Texture2D> src;
        check_hresult(access->GetInterface(__uuidof(ID3D11Texture2D), src.put_void()));
        D3D11_TEXTURE2D_DESC desc{};
        src->GetDesc(&desc);
        require(desc.Width >= unsigned(bounds.Width) && desc.Height >= unsigned(bounds.Height) &&
            desc.Format == DXGI_FORMAT_B8G8R8A8_UNORM, "Window texture changed");
        Bytes out(store::frameSize(area.width, area.height));
        if (area.width != width || area.height != height) {
            width = area.width;
            height = area.height;
            desc.Width = width;
            desc.Height = height;
            desc.BindFlags = 0;
            desc.MiscFlags = 0;
            desc.Usage = D3D11_USAGE_STAGING;
            desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
            staging = nullptr;
            check_hresult(device->CreateTexture2D(&desc, nullptr, staging.put()));
        }
        D3D11_BOX crop{unsigned(area.left), unsigned(area.top), 0,
            unsigned(area.left + width), unsigned(area.top + height), 1};
        context->CopySubresourceRegion(staging.get(), 0, 0, 0, 0, src.get(), 0, &crop);
        D3D11_MAPPED_SUBRESOURCE mapped{};
        check_hresult(context->Map(staging.get(), 0, D3D11_MAP_READ, 0, &mapped));
        const size_t row = size_t(width) * 4;
        if (mapped.RowPitch == row) std::memcpy(out.data(), mapped.pData, out.size());
        else for (int y = 0; y < height; ++y)
            std::memcpy(out.data() + size_t(y) * row,
                static_cast<const uint8_t*>(mapped.pData) + size_t(y) * mapped.RowPitch, row);
        context->Unmap(staging.get(), 0);
        return out;
    }
};

// On newer Windows builds the compositor can merge updates close to the
// default interval. Request low latency, and still use only delivered PTS.
// The SDK and OS are independent. Older versions must keep working.
template<class Session> int requestUpdates(const Session& session) {
    if constexpr (requires { session.MinUpdateInterval(1ms); }) {
        try {
            if (winrt::Windows::Foundation::Metadata::ApiInformation::IsPropertyPresent(
                    L"Windows.Graphics.Capture.GraphicsCaptureSession", L"MinUpdateInterval")) {
                session.MinUpdateInterval(1ms);
                return 1;
            }
        } catch (const winrt::hresult_error&) {
            return -1; // Driver rejected the optional hint. Use the OS default.
        }
    }
    return 0; // Not available in this SDK or OS.
}

// FrameArrived is raised on a WinRT worker. Keep all Direct3D work and stop
// handling on one consumer thread, with no window message loop requirement.
class Stream {
    capture::Direct3D11CaptureFramePool pool{nullptr};
    capture::GraphicsCaptureSession session{nullptr};
    std::shared_ptr<winrt::handle> signal;
    winrt::event_token listener{};
public:
    int requestedIntervalMs = 0;
    Stream(Device& device, const capture::GraphicsCaptureItem& item) {
        signal = std::make_shared<winrt::handle>(CreateEventW(nullptr, FALSE, FALSE, nullptr));
        winrt::check_bool(bool(*signal));
        pool = capture::Direct3D11CaptureFramePool::CreateFreeThreaded(device.projected,
            dx::DirectXPixelFormat::B8G8R8A8UIntNormalized, 4, item.Size());
        session = pool.CreateCaptureSession(item);
        session.IsCursorCaptureEnabled(false);
        requestedIntervalMs = requestUpdates(session);
        listener = pool.FrameArrived([handle = signal](auto&&, auto&&) { SetEvent(handle->get()); });
        session.StartCapture();
    }
    ~Stream() {
        try {
            pool.FrameArrived(listener);
            session.Close();
            pool.Close();
        } catch (...) {}
    }
    capture::Direct3D11CaptureFrame next() {
        if (auto frame = pool.TryGetNextFrame()) return frame;
        WaitForSingleObject(signal->get(), 20);
        return nullptr;
    }
};

Region calibrate(Device& device, const capture::GraphicsCaptureItem& item, HWND window, int cw, int ch) {
    const auto size = item.Size();
    const int w = size.Width, h = size.Height;
    const double scale = double(GetDpiForWindow(window)) / 96;
    Stream stream(device, item);
    const auto end = Clock::now() + 5s;
    while (Clock::now() < end) {
        auto frame = stream.next();
        if (!frame) continue;
        const auto p = device.pixels(frame, {0, 0, w, h});
        int x0 = w, x1 = 0, y0 = h, y1 = 0, count = 0;
        for (int y = 0; y < h; ++y) {
            for (int x = 0; x < w; ++x) {
                const auto offset = size_t(y * w + x) * 4;
                if (p[offset] > 210 && p[offset+1] < 45 && p[offset+2] > 210) {
                    ++count;
                    x0 = std::min(x0, x); y0 = std::min(y0, y);
                    x1 = std::max(x1, x); y1 = std::max(y1, y);
                }
            }
        }
        const int width = x1 - x0 + 1, height = y1 - y0 + 1;
        if (!count || count < width * height * .986 || std::abs(width - cw * scale) > 2 ||
            std::abs(height - ch * scale) > 2) continue;
        const auto center = size_t((y0 + height / 2) * w + x0 + width / 2) * 4;
        if (p[center+1] < 180 || p[center] > 80 || p[center+2] > 80) continue;
        return {x0, y0, width, height};
    }
    throw std::runtime_error("Cannot identify the calibrated viewport");
}

bool finishRequested() {
    DWORD count = 0;
    require(PeekNamedPipe(GetStdHandle(STD_INPUT_HANDLE), nullptr, 0, nullptr, &count, nullptr) != 0,
        "Controller disconnected");
    if (!count) return false;
    std::string line;
    require(std::getline(std::cin, line) && line == "finish", "Recording cancelled");
    return true;
}

void record(const std::wstring& id, int width, int height, const fs::path& dir) {
    const HWND window = findWindow(id);
    DWORD owner = 0;
    GetWindowThreadProcessId(window, &owner);
    const UINT dpi = GetDpiForWindow(window);
    require(owner && dpi && width > 0 && height > 0, "Window is unavailable");
    require(available() && activeDisplays() > 0, "Windows Graphics Capture needs an active desktop");
    auto factory = winrt::get_activation_factory<capture::GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    capture::GraphicsCaptureItem item{nullptr};
    check_hresult(factory->CreateForWindow(window, winrt::guid_of<capture::IGraphicsCaptureItem>(),
        winrt::put_abi(item)));
    Device device;
    const auto size = item.Size();
    const Region area = calibrate(device, item, window, width, height);
    std::cout << "{\"ready\":true,\"source\":\"Windows Graphics Capture (BGRA)\",\"width\":"
        << area.width << ",\"height\":" << area.height << ",\"left\":" << area.left
        << ",\"top\":" << area.top << "}" << std::endl;
    std::string line;
    require(std::getline(std::cin, line) && line == "start", "Cancelled before recording");
    store::Writer writer(dir, area.width, area.height);
    double readbackMs = 0, writeMs = 0, maxReadbackMs = 0, maxWriteMs = 0;
    size_t overBudget = 0;
    int requestedIntervalMs = 0;
    {
        // A fresh frame pool prevents any queued calibration pixel reaching disk.
        Stream stream(device, item);
        requestedIntervalMs = stream.requestedIntervalMs;
        auto until = Clock::now() + 5s;
        while (!finishRequested()) {
            DWORD pid = 0;
            GetWindowThreadProcessId(window, &pid);
            require(pid == owner && IsWindowVisible(window) && !IsIconic(window) &&
                GetDpiForWindow(window) == dpi, "Demo window changed or became unavailable");
            auto frame = stream.next();
            if (!frame) {
                require(writer.count || Clock::now() < until, "No frames from Windows Graphics Capture");
                continue;
            }
            auto actual = frame.ContentSize();
            require(actual.Width == size.Width && actual.Height == size.Height, "Window geometry changed");
            const auto ticks = frame.SystemRelativeTime().count();
            const auto beforeRead = Clock::now();
            auto pixels = device.pixels(frame, area);
            frame.Close(); // Return the surface before the compression queue can block.
            const auto afterRead = Clock::now();
            if (!writer.count) {
                const auto start = epochMs(ticks);
                std::cout << "{\"start\":" << std::setprecision(17) << start << "}" << std::endl;
            }
            writer.append(std::move(pixels), ticks);
            using Ms = std::chrono::duration<double, std::milli>;
            const double read = Ms(afterRead - beforeRead).count();
            const double write = Ms(Clock::now() - afterRead).count();
            readbackMs += read;
            writeMs += write;
            maxReadbackMs = std::max(maxReadbackMs, read);
            maxWriteMs = std::max(maxWriteMs, write);
            if (read + write > 1000.0 / 60) ++overBudget;
        }
    }
    writer.finish();
    std::cout << "{\"frames\":" << writer.count << ",\"idle\":" << writer.idle
        << ",\"timing\":{\"requestedIntervalMs\":" << requestedIntervalMs << std::fixed << std::setprecision(3)
        << ",\"readbackMeanMs\":" << readbackMs / writer.count << ",\"readbackMaxMs\":" << maxReadbackMs
        << ",\"writeMeanMs\":" << writeMs / writer.count << ",\"writeMaxMs\":" << maxWriteMs
        << ",\"overBudget\":" << overBudget << "}}" << std::endl;
}

// Exercise the actual lossless path on CI without a screen, driver or capture permission.
void selfTest(const fs::path& dir) {
    fs::create_directories(dir / L"private");
    store::Writer writer(dir, 128, 80);
    Bytes pixels(128 * 80 * 4, 255);
    writer.append(pixels, 1000000);
    writer.append(pixels, 1166667);
    pixels[0] = 0;
    writer.append(pixels, 1333333);
    writer.finish();
    store::decode(dir);
}
} // namespace

int wmain(int argc, wchar_t** argv) {
    try {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        winrt::init_apartment(winrt::apartment_type::multi_threaded);
        const std::wstring_view command = argc > 1 ? argv[1] : L"";
        if (command == L"status" || command == L"authorize") {
            bool ok = available();
            if (ok) { try { Device probe; } catch (...) { ok = false; } }
            const int displays = activeDisplays();
            std::cout << std::boolalpha << "{\"graphics\":" << ok << ",\"permission\":" << ok
                << ",\"displays\":" << displays << "}" << std::endl;
        } else if (command == L"record" && argc == 6) {
            record(argv[2], std::stoi(argv[3]), std::stoi(argv[4]), argv[5]);
        } else if (command == L"decode" && argc == 3) {
            store::decode(argv[2]);
        } else if (command == L"self-test" && argc == 3) {
            selfTest(argv[2]);
        } else throw std::runtime_error("Expected status, authorize, record or decode");
        return 0;
    } catch (const winrt::hresult_error& error) {
        std::cerr << "WGC HRESULT " << std::hex << error.code().value << std::endl;
        std::cout << "{\"error\":\"Windows Graphics Capture or Direct3D operation failed\"}" << std::endl;
    } catch (const std::exception& error) {
        std::cerr << error.what() << std::endl;
        std::cout << "{\"error\":\"Could not record or decode the isolated demo window\"}" << std::endl;
    }
    return 1;
}
