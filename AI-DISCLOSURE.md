# Gen AI Use Declaration

## Maintainer contributions

Anuradha Wickramarachchi designed the application architecture, wrote a substantial portion of the implementation, refined the interface and behaviour, and carried out the project’s hands-on testing. He used AI for boilerplate, code completion and summarising technical documentation. He also directed specific implementation changes carried out by Codex.

Drawing on his experience with Rust’s ownership model, Anuradha identified that TypeScript was retaining a redundant copy of the mesh geometry. He directed Codex to keep the geometry in the native Rust store, preserve its API and expose only a summary to TypeScript. He chose UUIDs for mesh identity and specified Rust structs with `#[derive(JsObject)]` so NSH could generate the TypeScript definitions for `MeshSummary` and `MeshBounds`. Codex generated the loader and UI changes from those design decisions.

## Where AI contributed

Under Anuradha’s direction, Codex implemented the mesh ownership changes across Rust and TypeScript, wrote two Rust unit tests and ran additional checks on Linux. It also updated the website gallery and installation guides, and helped draft this declaration. For Flatpak distribution, Codex wrote the release workflow changes and the configuration NSH uses to generate the store listing and manifest.

Anuradha ran Qwen 4 35B A3D MoE locally through OpenCode to keep costs low during the project’s initial heavy use of AI. He used it to find relevant Native Shell (NSH) documentation and distil its guidance into practices suited to Mesh Viewer. The model also helped him write idiomatic TSX and apply NSH syntax and conventions in the UI.
