import { FileInput, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { CollectionMethod, CollectorKind, OfferStatus } from "@/lib/types";
import { parseTags } from "@/lib/utils";
import { Panel, TextInput, TextArea, SelectField, SubmitButton, type Message } from "./controls";
import { request } from "./request";
import { collectorKindOptions } from "./sources";

const statusOptions: Array<[OfferStatus, string]> = [
  ["in_stock", "有货"],
  ["out_of_stock", "缺货"],
];

export function ManualPanel({ setGlobalMessage }: { setGlobalMessage: (message: Message) => void }) {
  const [loadingAction, setLoadingAction] = useState<string | null>(null);

  async function submitSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoadingAction("source");
    const form = new FormData(event.currentTarget);
    const result = await request("/api/admin/sources", {
      name: String(form.get("name") || ""),
      entryUrl: String(form.get("entryUrl") || ""),
      baseUrl: String(form.get("baseUrl") || "") || null,
      collectionMethod: String(form.get("collectionMethod") || "manual") as CollectionMethod,
      collectorKind: String(form.get("collectorKind") || "auto") as CollectorKind,
      enabled: true,
      notes: String(form.get("notes") || "") || null,
    });
    setLoadingAction(null);
    setGlobalMessage(result.ok ? { type: "success", text: "来源已保存，刷新页面后可查看。" } : { type: "error", text: result.message || "保存失败。" });
  }

  async function submitOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoadingAction("manual-offer");
    const form = new FormData(event.currentTarget);
    const tags = parseTags(String(form.get("tags") || ""));
    const priceValue = String(form.get("price") || "");
    const result = await request("/api/admin/manual-offer", {
      sourceName: String(form.get("sourceName") || ""),
      sourceUrl: String(form.get("sourceUrl") || ""),
      sourceStoreName: String(form.get("sourceStoreName") || ""),
      sourceTitle: String(form.get("sourceTitle") || ""),
      price: priceValue ? Number(priceValue) : null,
      currency: "CNY",
      status: String(form.get("status") || "unknown") as OfferStatus,
      url: String(form.get("url") || ""),
      tags,
      stockCount: null,
    });
    setLoadingAction(null);
    setGlobalMessage(result.ok ? { type: "success", text: "手动报价已保存，刷新页面后可查看。" } : { type: "error", text: result.message || "保存失败。" });
  }

  return (
    <div role="tabpanel" id="tabpanel-manual" aria-labelledby="admin-tab-manual" className="grid gap-5 lg:grid-cols-2">
      <Panel title="新增来源" icon={<Plus size={17} />}>
        <form onSubmit={submitSource} className="space-y-3">
          <TextInput name="name" label="来源名称" placeholder="例如 Aisou智充" />
          <TextInput name="entryUrl" label="入口链接" placeholder="https://example.com/" type="url" />
          <TextInput name="baseUrl" label="主域名" placeholder="https://example.com" type="url" required={false} />
          <SelectField name="collectionMethod" label="采集方式" options={[
            ["http", "自动接口采集"],
            ["browser", "浏览器采集"],
            ["manual", "采集器待办"],
          ]} />
          <SelectField name="collectorKind" label="解析器" options={collectorKindOptions} />
          <TextArea name="notes" label="备注" placeholder="采集限制、WAF、登录要求等" required={false} />
          <SubmitButton loading={loadingAction === "source"} label="保存来源" />
        </form>
      </Panel>

      <Panel title="调试补录报价" icon={<FileInput size={17} />}>
        <p className="mb-3 text-xs leading-5 text-[#60737f]">
          仅用于排查分类和展示，不作为渠道长期维护方式。
        </p>
        <form onSubmit={submitOffer} className="space-y-3">
          <TextInput name="sourceName" label="来源名称" placeholder="例如 LDXP Pixelshop" />
          <TextInput name="sourceUrl" label="来源入口" placeholder="https://pay.ldxp.cn/shop/pixelshop" type="url" />
          <TextInput name="sourceStoreName" label="店铺名称" placeholder="可留空" required={false} />
          <TextArea name="sourceTitle" label="原始商品名" placeholder="复制卡网里的完整商品名" />
          <div className="grid grid-cols-2 gap-2">
            <TextInput name="price" label="价格" placeholder="35" type="number" />
            <SelectField name="status" label="状态" options={statusOptions} />
          </div>
          <TextInput name="url" label="购买链接" placeholder="https://example.com/item/xxx" type="url" />
          <TextInput name="tags" label="标签" placeholder="无质保, 自动发货" required={false} />
          <SubmitButton loading={loadingAction === "manual-offer"} label="保存报价" />
        </form>
      </Panel>
    </div>
  );
}
