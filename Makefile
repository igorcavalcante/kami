.PHONY: run dev build bundle test check install clean

.DEFAULT_GOAL := run

run: dev

dev:
	npm run tauri dev

build:
	npm run tauri build -- --no-bundle

bundle:
	npm run tauri build

test:
	npm test
	cargo test --manifest-path src-tauri/Cargo.toml

check:
	npm run typecheck
	cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets

install:
	npm install

clean:
	rm -rf dist
	cargo clean --manifest-path src-tauri/Cargo.toml
