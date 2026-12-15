"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppLogo } from "@/components/AppLogo";
import { AppearanceSettings } from "./AppearanceSettings";
import { FeedbackChat } from "@/components/FeedbackChat";
import { OptionalSiPet } from "@/components/OptionalSiPet";

export function ProductDetailHeader() {
  const [returnHref, setReturnHref] = useState("/");

  useEffect(() => {
    window.queueMicrotask(() => {
      setReturnHref(buildReturnHref(new URLSearchParams(window.location.search).get("back") || undefined));
    });
  }, []);

  return (
    <>
      <header className="detail-nav">
        <div className="detail-width">
          <Link href={returnHref} aria-label="可乐AI比价 首页">
            <AppLogo compact />
          </Link>
          <div className="detail-links flex items-center gap-3">
            <Link href={returnHref}>
              <ArrowLeft size={16} />
              返回首页
            </Link>
            <AppearanceSettings />
          </div>
        </div>
      </header>
      <FeedbackChat />
      <OptionalSiPet />
    </>
  );
}

function buildReturnHref(back: string | undefined): string {
  if (!back) return "/";

  const source = new URLSearchParams(back.replace(/^\?/, ""));
  const safe = new URLSearchParams();
  const allowedKeys = ["q", "platform", "type", "stock", "sort", "min", "max", "view", "scope"];

  allowedKeys.forEach((key) => {
    const value = source.get(key);
    if (value) safe.set(key, value);
  });

  const query = safe.toString();
  return query ? `/?${query}` : "/";
}
