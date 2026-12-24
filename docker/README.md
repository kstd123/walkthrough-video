# Offline Linux demo

From the repository root, build the CLI and a Chromium runtime with Latin, CJK and emoji fonts.

```sh
docker build -f docker/Dockerfile -t walkthrough-local .
docker run --name walkthrough-example --network=none --shm-size=1g walkthrough-local
docker cp walkthrough-example:/work/out ./walkthrough-example
docker rm walkthrough-example
```

The default command records Lumo in standard mode at 1080p30 and checks the WebM using the bundled browser. Read `walkthrough-example/render-report.json` for the decoded frame count and QA status. Paths in the report are container paths. The output directory also contains private source frames, so share only reviewed video and poster files.

The build downloads npm dependencies and Debian packages. During recording the container uses the installed Chromium and runs as the non-root `node` user. [Dockerfile.dockerignore](Dockerfile.dockerignore) limits the [build context](https://docs.docker.com/build/concepts/context/#filename-and-location) to CLI sources, dependencies, templates and the built-in demo assets. Local captures, browser profiles, Git history and host configuration are excluded.

For a custom recording, mount public test fixtures read-only and a separate directory writable by UID 1000. Use container paths for all inputs and outputs. Keep network access disabled for local demos. The CLI accepts the same arguments after the image name.

```sh
docker run --rm --network=none --shm-size=1g walkthrough-local doctor
```
