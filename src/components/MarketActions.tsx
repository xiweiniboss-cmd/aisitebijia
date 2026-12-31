"use client";

import { MessagesSquare } from "lucide-react";
import { AppearanceSettings } from "./AppearanceSettings";

export function MarketActions() {
  return (
    <div className="market-actions">
      <button type="button" className="market-feedback" aria-label="在线反馈" aria-haspopup="dialog"
        onClick={() => window.dispatchEvent(new Event("open-feedback-chat"))}>
        <MessagesSquare size={17} /><span>在线反馈</span>
      </button>
      <AppearanceSettings />
    </div>
  );
}
