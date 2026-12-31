import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import { type ReactNode } from "react";

export type Message = {
  type: "success" | "error" | "info";
  text: string;
};

export type RowFeedback = Message & { id: string };

export function Panel({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="admin-panel">
      <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#202829]">
        {icon}
        {title}
      </div>
      {children}
    </section>
  );
}

export function MessageBox({ message, onDismiss }: { message: Message; onDismiss?: () => void }) {
  const styles =
    message.type === "success"
      ? "border-[#2f7a4b]/20 bg-[#e8f3ec] text-[#2f7a4b]"
      : message.type === "error"
        ? "border-[#9b3328]/20 bg-[#fbe9e7] text-[#9b3328]"
        : "border-[#47657a]/20 bg-[#eef3f8] text-[#47657a]";
  const Icon = message.type === "success" ? CheckCircle2 : AlertTriangle;

  return (
    <div role={message.type === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${styles}`}>
      <Icon size={17} className="mt-0.5 shrink-0" />
      <span className="flex-1">{message.text}</span>
      {onDismiss && (
        <button type="button" aria-label="关闭提示" onClick={onDismiss} className="shrink-0 opacity-60 transition-opacity hover:opacity-100">
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return (
    <div className="admin-empty">
      {icon}
      <p className="mt-3 text-sm font-medium text-[#2d3435]">{title}</p>
      <p className="mt-1 text-xs text-[#60737f]">{description}</p>
    </div>
  );
}

export function ActionRow({
  title,
  description,
  buttonLabel,
  buttonIcon,
  loading,
  onClick,
  primary,
}: {
  title: string;
  description: string;
  buttonLabel: string;
  buttonIcon: ReactNode;
  loading: boolean;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-medium text-[#2d3435]">{title}</p>
        <p className="mt-1 text-sm text-[#5a6061]">{description}</p>
      </div>
      <button
        type="button"
        onClick={onClick}
        disabled={loading}
        className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-colors disabled:opacity-60 ${
          primary
            ? "admin-primary text-white"
            : "border border-[#adb3b4]/30 bg-white text-[#2d3435] hover:bg-[#f2f4f4]"
        }`}
      >
        {loading ? <Loader2 size={15} className="animate-spin" /> : buttonIcon}
        {buttonLabel}
      </button>
    </div>
  );
}

export function Divider() {
  return <div className="my-4 border-t border-[#adb3b4]/15" />;
}

export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "info" | "warn" }) {
  const styles =
    tone === "info"
      ? "bg-[#eef3f8] text-[#47657a]"
      : tone === "warn"
        ? "bg-[#fff7e8] text-[#7a541b]"
        : "bg-[#f2f4f4] text-[#5a6061]";
  return <span className={`rounded-full px-2 py-0.5 text-xs ${styles}`}>{children}</span>;
}

export function UrlLine({ label, href, tone = "muted" }: { label: string; href: string; tone?: "muted" | "strong" }) {
  const textClass = tone === "strong" ? "text-[#2f7a4b] hover:text-[#256a3d]" : "text-[#5a6061] hover:text-[#2d3435]";

  return (
    <p className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="font-medium text-[#2d3435]">{label}：</span>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex min-w-0 items-center gap-1 break-all transition-colors ${textClass}`}
      >
        <span className="break-all">{href}</span>
        <ExternalLink size={12} className="shrink-0" />
      </a>
    </p>
  );
}

type FieldProps = {
  label: string;
  name: string;
  placeholder: string;
  required?: boolean;
};

export function TextInput({ label, type = "text", required = true, ...field }: FieldProps & { type?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-[#5a6061]">{label}</span>
      <input
        {...field}
        required={required}
        type={type}
        step={type === "number" ? "0.01" : undefined}
        min={type === "number" ? "0" : undefined}
        className="h-10 w-full rounded-lg border border-[#adb3b4]/40 bg-white px-3 text-sm outline-none transition-colors focus:border-[#2d3435]"
      />
    </label>
  );
}

export function TextArea({ label, required = true, ...field }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-[#5a6061]">{label}</span>
      <textarea
        {...field}
        required={required}
        rows={3}
        className="w-full resize-y rounded-lg border border-[#adb3b4]/40 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-[#2d3435]"
      />
    </label>
  );
}

export function SelectField({ label, name, options }: {
  label: string;
  name: string;
  options: [string, string][];
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-[#5a6061]">{label}</span>
      <select name={name} className="h-10 w-full rounded-lg border border-[#adb3b4]/40 bg-white px-3 text-sm outline-none transition-colors focus:border-[#2d3435]">
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );
}

export function SubmitButton({ loading, label }: { loading: boolean; label: string }) {
  return (
    <button type="submit" disabled={loading} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg admin-primary px-4 text-sm font-medium text-white transition-colors disabled:opacity-60">
      {loading ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
      {label}
    </button>
  );
}

export function rowFeedbackClass(value: RowFeedback["type"]): string {
  if (value === "success") return "bg-[#e8f3ec] text-[#2f7a4b]";
  if (value === "info") return "bg-[#eef3f8] text-[#47657a]";
  return "bg-[#fbe9e7] text-[#9b3328]";
}
