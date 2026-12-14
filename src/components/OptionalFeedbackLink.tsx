import { Component, lazy, Suspense } from "react";

// Same isolation idea as the former OptionalSiPet: a failed feedback chunk or render
// must not replace the price list with global-error.
const FeedbackLink = lazy(() =>
  import("./FeedbackLink").then(
    ({ FeedbackLink }) => ({ default: FeedbackLink }),
    () => ({ default: () => null }),
  ),
);

export class OptionalFeedbackLink extends Component {
  state = { mounted: false, failed: false };

  componentDidMount() {
    this.setState({ mounted: true });
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.mounted || this.state.failed) return null;
    return (
      <Suspense fallback={null}>
        <FeedbackLink />
      </Suspense>
    );
  }
}
