#pragma once
#include <compressapi.h>
#include <wincodec.h>
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <deque>
#include <filesystem>
#include <fstream>
#include <future>
#include <iomanip>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <vector>

// Lossless, private BGRA frame log. XPRESS, Direct3D and WIC are Windows APIs.
// The recorder never spends its 16.7 ms frame budget writing PNG files.
// The frame index is published only after every image has finished decoding.
namespace store {
namespace fs = std::filesystem;
using Bytes = std::vector<uint8_t>;
constexpr uint32_t signature = 0x31435657; // WVC1
constexpr int64_t ticksPerSecond = 10'000'000;
inline void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}
inline size_t frameSize(uint32_t width, uint32_t height) {
    require(width > 0 && height > 0 && uint64_t(width) * height <= 16'777'216,
        "Unsupported capture dimensions");
    return size_t(width) * height * 4;
}
template <typename T> void put(std::ostream& out, T value) {
    out.write(reinterpret_cast<const char*>(&value), sizeof(value));
}
template <typename T> T get(std::istream& in) {
    T value{};
    in.read(reinterpret_cast<char*>(&value), sizeof(value));
    return value;
}
inline Bytes pack(const Bytes& frame) {
    Bytes packed(frame.size() * 2 + 65536);
    COMPRESSOR_HANDLE compressor{};
    SIZE_T count{};
    winrt::check_bool(CreateCompressor(COMPRESS_ALGORITHM_XPRESS, nullptr, &compressor));
    BOOL ok = Compress(compressor, const_cast<uint8_t*>(frame.data()), frame.size(),
                       packed.data(), packed.size(), &count);
    CloseCompressor(compressor);
    require(ok && count > 0, "Cannot compress captured pixels");
    packed.resize(count);
    return packed;
}
inline Bytes unpack(Bytes& packed, size_t desired) {
    Bytes raw(desired);
    DECOMPRESSOR_HANDLE decoder{};
    SIZE_T count{};
    winrt::check_bool(CreateDecompressor(COMPRESS_ALGORITHM_XPRESS, nullptr, &decoder));
    BOOL ok = Decompress(decoder, packed.data(), packed.size(), raw.data(), desired, &count);
    CloseDecompressor(decoder);
    require(ok && count == desired, "Corrupt private capture");
    return raw;
}

class Writer {
    struct Queued {
        int64_t timestamp;
        std::future<Bytes> data;
    };
    std::deque<Queued> queue;
    std::ofstream out;
    std::ofstream pts;
    std::shared_ptr<Bytes> previous;
    int64_t first = 0;
    int64_t last = 0;
    size_t maxQueue;
    size_t rawSize;

    void drain() {
        auto& frame = queue.front();
        Bytes pixels = frame.data.valid() ? frame.data.get() : Bytes{};
        put(out, frame.timestamp);
        put(out, uint32_t(pixels.size()));
        if (!pixels.empty()) out.write(reinterpret_cast<const char*>(pixels.data()), pixels.size());
        queue.pop_front();
    }
public:
    size_t count = 0;
    size_t idle = 0;
    Writer(const fs::path& dir, uint32_t width, uint32_t height) {
        rawSize = frameSize(width, height);
        maxQueue = std::clamp<size_t>(64 * 1024 * 1024 / rawSize, 2, 6);
        require(!fs::exists(dir / L"master.wvc") && !fs::exists(dir / L"pts.json"), "Capture already exists");
        out.exceptions(std::ios::badbit | std::ios::failbit);
        pts.exceptions(std::ios::badbit | std::ios::failbit);
        out.open(dir / L"master.wvc", std::ios::binary);
        pts.open(dir / L"pts.json");
        pts << std::setprecision(15) << '[';
        put(out, signature);
        put(out, width);
        put(out, height);
    }
    void append(Bytes pixels, int64_t ticks) {
        require(pixels.size() == rawSize && ticks >= last, "Invalid source frame");
        last = ticks;
        if (!count) first = ticks;
        const int64_t offset = ticks - first;
        if (count) pts << ',';
        pts << double(offset) / ticksPerSecond;
        if (previous && *previous == pixels) {
            ++idle;
            queue.push_back({offset, {}});
        } else {
            previous = std::make_shared<Bytes>(std::move(pixels));
            queue.push_back({offset, std::async(std::launch::async, [frame = previous] { return pack(*frame); })});
        }
        ++count;
        if (queue.size() >= maxQueue) drain();
    }
    void finish() {
        require(count > 0, "No captured frames");
        while (!queue.empty()) drain();
        put(out, int64_t(-1));
        put(out, uint64_t(count));
        out.close();
        pts << ']';
        pts.close();
    }
};

inline void writePNG(const fs::path& file, uint32_t width, uint32_t height, Bytes& pixels) {
    winrt::init_apartment(winrt::apartment_type::multi_threaded);
    try {
        using winrt::check_hresult;
        winrt::com_ptr<IWICImagingFactory> factory;
        check_hresult(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
            __uuidof(IWICImagingFactory), factory.put_void()));
        winrt::com_ptr<IWICStream> stream;
        check_hresult(factory->CreateStream(stream.put()));
        check_hresult(stream->InitializeFromFilename(file.c_str(), GENERIC_WRITE));
        winrt::com_ptr<IWICBitmapEncoder> encoder;
        check_hresult(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, encoder.put()));
        check_hresult(encoder->Initialize(stream.get(), WICBitmapEncoderNoCache));
        winrt::com_ptr<IWICBitmapFrameEncode> frame;
        check_hresult(encoder->CreateNewFrame(frame.put(), nullptr));
        check_hresult(frame->Initialize(nullptr));
        check_hresult(frame->SetSize(width, height));
        auto format = GUID_WICPixelFormat32bppBGRA;
        check_hresult(frame->SetPixelFormat(&format));
        require(IsEqualGUID(format, GUID_WICPixelFormat32bppBGRA), "Unexpected PNG pixel layout");
        check_hresult(frame->WritePixels(height, width * 4, UINT(pixels.size()), pixels.data()));
        check_hresult(frame->Commit());
        check_hresult(encoder->Commit());
    } catch (...) {
        winrt::uninit_apartment();
        throw;
    }
    winrt::uninit_apartment();
}

inline void decode(const fs::path& dir) {
    std::ifstream in;
    in.exceptions(std::ios::failbit | std::ios::badbit);
    in.open(dir / L"master.wvc", std::ios::binary);
    require(get<uint32_t>(in) == signature, "Unknown capture file");
    const auto width = get<uint32_t>(in);
    const auto height = get<uint32_t>(in);
    const auto size = frameSize(width, height);
    std::deque<std::future<void>> queue;
    size_t count = 0, unique = 0, previous = 0;
    int64_t last = 0;
    std::ofstream index;
    index.exceptions(std::ios::badbit | std::ios::failbit);
    index.open(dir / L"frame-files.partial");
    index << '[';
    for (;;) {
        auto pts = get<int64_t>(in);
        if (pts == -1) break;
        require(pts >= last && (count || !pts), "Invalid master timestamps");
        last = pts;
        const auto bytes = get<uint32_t>(in);
        require(bytes <= size * 2 + 65536 && (count || bytes), "Invalid compressed frame size");
        if (bytes) {
            Bytes packed(bytes);
            in.read(reinterpret_cast<char*>(packed.data()), bytes);
            auto file = dir / L"private" / (std::to_wstring(count) + L".png");
            queue.push_back(std::async(std::launch::async, [=, block = std::move(packed)]() mutable {
                auto pixels = unpack(block, size);
                writePNG(file, width, height, pixels);
            }));
            previous = count;
            ++unique;
        }
        if (count) index << ',';
        index << previous;
        ++count;
        if (queue.size() >= 4) { queue.front().get(); queue.pop_front(); }
    }
    require(count && get<uint64_t>(in) == count, "Truncated private capture");
    for (auto& task : queue) task.get();
    index << ']';
    index.close();
    fs::rename(dir / L"frame-files.partial", dir / L"frame-files.json");
    std::cout << "{\"decoded\":" << count << ",\"unique\":" << unique << "}" << std::endl;
}
} // namespace store
