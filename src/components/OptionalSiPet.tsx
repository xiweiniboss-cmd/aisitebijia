import { Component, lazy, Suspense } from "react";

// A cached import failure can reject immediately on the next page in WebKit.
const SiPet = lazy(() => import("./SiPet").then(
  ({ SiPet }) => ({ default: SiPet }),
  () => ({ default: () => null }),
));

// Keep the boundary in the existing page client bundle so a failed pet chunk
// or initialization error cannot replace the price list with the global error page.
export class OptionalSiPet extends Component {
  state = { mounted: false, failed: false };

  componentDidMount() {
    // The pet is hidden until positioned. Don't hydrate a portrait that a
    // failed client import cannot render, or fetch its animation before then.
    this.setState({ mounted: true });
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.mounted || this.state.failed) return null;
    return (
      <Suspense fallback={null}>
        <SiPet />
      </Suspense>
    );
  }
}
