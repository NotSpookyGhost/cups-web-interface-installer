.PHONY: all build build-ui build-go build-universal build-all test test-live run run-mock clean

# The version the binary reports. Local builds are "dev"; the release workflow
# passes the tag's version, as in `make build VERSION=0.2.1`. "=" rather than
# "?=", so a VERSION in the shell's environment can't stamp a local build.
VERSION = 1.0.10
VERSION_FLAG := -X github.com/PaperCutSoftware/cups-web-interface/internal/version.Version=$(VERSION)

all: build

build-ui:
	@echo "Building frontend SPA..."
	cd web && npm run build

build-go:
	@echo "Compiling native Go binary..."
	@mkdir -p bin
	go build -trimpath -ldflags="$(VERSION_FLAG)" -o bin/cups-webui ./cmd/cups-webui

build-universal: build-ui
	@echo "Compiling Universal (Apple Silicon + Intel) binary..."
	@mkdir -p bin
	CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags="-s -w $(VERSION_FLAG)" -o bin/cups-webui-arm64 ./cmd/cups-webui
	CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -trimpath -ldflags="-s -w $(VERSION_FLAG)" -o bin/cups-webui-amd64 ./cmd/cups-webui
	lipo -create -output bin/cups-webui bin/cups-webui-arm64 bin/cups-webui-amd64
	@rm bin/cups-webui-arm64 bin/cups-webui-amd64
	@echo "Universal binary complete: ./bin/cups-webui"
	@lipo -info bin/cups-webui

build: build-universal
	@echo "Build complete: ./bin/cups-webui"

test:
	@echo "Running backend test suite..."
	go test -v ./...

# Also runs the tests that change this Mac's CUPS: they add and delete a test
# queue, and set the default printer and a printer option, then set them back.
test-live:
	@echo "Running backend test suite, including tests that change this Mac's CUPS..."
	CUPS_WEBUI_LIVE_TESTS=1 go test -v ./...

run: build-go
	./bin/cups-webui

run-mock: build-go
	./bin/cups-webui -mock

clean:
	rm -rf bin/
	rm -rf internal/web/dist/
