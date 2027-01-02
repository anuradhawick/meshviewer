// The home page: a drop target and a clean starting point while no view is open.

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "nsh-ui";

export function EmptyState() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Drop mesh files here to add them to the view</EmptyTitle>
        <EmptyDescription>
          Supported: OBJ, STL, PLY, GLB, GLTF, OFF, 3MF, STEP, STP — or use “Open…” above
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
