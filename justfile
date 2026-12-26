prettier := "npx --yes prettier@3.5.0"
typescript := 'App.tsx "src/**/*.{ts,tsx}"'
rustfmt := "cargo fmt --manifest-path ext/mesh-native/Cargo.toml"

default:
    @just --list

# Format TypeScript and Rust sources.
format: format-ts format-rust

format-ts:
    {{prettier}} --write {{typescript}}

format-rust:
    {{rustfmt}}

# Check formatting without rewriting sources.
format-check:
    {{prettier}} --check {{typescript}}
    {{rustfmt}} --check
