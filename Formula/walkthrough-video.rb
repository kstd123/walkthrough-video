class WalkthroughVideo < Formula
  desc "Record and edit local web product demonstrations with WebCodecs"
  homepage "https://github.com/kstd123/walkthrough-video"
  url "https://github.com/kstd123/walkthrough-video.git",
      tag: "v3.0.0"
  version "3.0.0"
  license "MIT"

  depends_on "node"

  def install
    system "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", "--include=dev"
    system "node", "scripts/build.mjs"
    system "npm", "prune", "--ignore-scripts", "--no-audit", "--no-fund", "--omit=dev"
    (libexec/"packages").install "packages/cli"
    libexec.install "node_modules"
    bin.install_symlink libexec/"packages/cli/dist/cli.mjs" => "walkthrough-video"
    bin.install_symlink "walkthrough-video" => "walkthrough"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/walkthrough-video --version").strip
    assert_match "gradient-launch", shell_output("#{bin}/walkthrough templates")
  end
end
