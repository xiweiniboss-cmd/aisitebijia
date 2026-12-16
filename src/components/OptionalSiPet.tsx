import { Component, lazy, Suspense } from "react";

// Keep this inside the existing client entries. A separate RSC entry would
// put another small chunk on the critical path for both pages.
const SiPet = lazy(() => import("./SiPet").catch(() => ({ default: () => null })));

export class OptionalSiPet extends Component {
  state = { mounted: false, failed: false };

  componentDidMount() {
    this.setState({ mounted: true });
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return null;
    const pending = <span hidden data-pet-pending="" />;
    if (!this.state.mounted) return pending;
    return (
      <Suspense fallback={pending}>
        <SiPet />
      </Suspense>
    );
  }
}
