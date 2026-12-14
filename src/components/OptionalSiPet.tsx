import { Component, lazy, Suspense } from "react";

const SiPet = lazy(() => import("./SiPet").then(({ SiPet }) => ({ default: SiPet })));

// Keep the boundary in the existing page client bundle so a failed pet chunk
// or initialization error cannot replace the price list with the global error page.
export class OptionalSiPet extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return null;
    return (
      <Suspense fallback={null}>
        <SiPet />
      </Suspense>
    );
  }
}
