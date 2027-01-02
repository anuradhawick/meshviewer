// The home page: a drop target and a clean starting point while no view is open.

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "nsh-ui";
import { MESH_EXTENSIONS } from "../mesh";

export function EmptyState() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Drop mesh files here to add them to the view</EmptyTitle>
        <EmptyDescription>
          Supported: {MESH_EXTENSIONS.join(", ").toUpperCase()} — or use “Open…” above
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
