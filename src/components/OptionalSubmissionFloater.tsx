"use client";

import { Component, lazy, Suspense } from "react";

// Same isolation idea as OptionalFeedbackLink: a failed submission chunk or
// render must not replace the price list with global-error.
const SubmissionFloater = lazy(() =>
  import("./SubmissionFloater").then(
    ({ SubmissionFloater }) => ({ default: SubmissionFloater }),
    () => ({ default: () => null }),
  ),
);

export class OptionalSubmissionFloater extends Component {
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
        <SubmissionFloater />
      </Suspense>
    );
  }
}
