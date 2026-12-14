import { MessageCircle } from "lucide-react";
import { Component, lazy, Suspense } from "react";

const Chat = lazy(() => import("./Chat").catch(() => ({ default: () => null })));
const key = "si-chat:v1";
export type Session = { sessionId: string; token: string };
let memory: Session | null = null;

export function readSession(): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (typeof value?.sessionId === "string" && typeof value.token === "string") return value;
  } catch { /* Private browsing may disable storage. */ }
  return memory;
}

function saveSession(value: Session | null) {
  memory = value;
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch { /* Keep the session in memory. */ }
}

// Only the header owns the drawer. Neither entry depends on the pet chunk.
export class FeedbackLink extends Component {
  state = { open: false, failed: false };

  open = () => this.setState({ open: true });

  componentDidMount() {
    window.addEventListener("open-feedback-chat", this.open);
  }

  componentWillUnmount() {
    window.removeEventListener("open-feedback-chat", this.open);
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return (
      <>
        <button type="button" className="feedback-link" aria-haspopup="dialog" onClick={this.open}>
          <MessageCircle size={16} />反馈
        </button>
        {this.state.open && !this.state.failed && (
          <Suspense fallback={null}>
            <Chat session={readSession()} saveSession={saveSession} close={() => this.setState({ open: false })} />
          </Suspense>
        )}
      </>
    );
  }
}
