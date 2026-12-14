"use client";

import {
  ArrowUpDown, ArrowUpRight, CheckCircle2, ChevronDown, CircleOff, Clock3, Database,
  Layers3, LayoutGrid, List, Package, Plus, Search, SlidersHorizontal, Store, Table2, X,
} from "lucide-react";
import { InteractiveProductShowcase } from "./InteractiveProductShowcase";
import "./explorer.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { sourceLabel, sourceSecondaryLabel } from "@/components/offerLabels";
import { AppLogo } from "@/components/AppLogo";
import { BrandIcon } from "@/components/BrandIcon";
import { FeedbackLink } from "@/components/FeedbackLink";
import {
  collectOfferFlags,
  isAvailable,
  platformOptions,
  productTypeOptions,
} from "@/lib/catalog";
import type { CanonicalProduct, ExplorerData, ExplorerProductSummary, RawOffer } from "@/lib/types";
import { searchProducts, searchTerms } from "@/lib/searchProducts";
import { formatCurrency, formatRelativeTime } from "@/lib/utils";

type SortMode = "available_price" | "price" | "updated" | "channels";
type ViewMode = "cards" | "table";
type ScopeMode = "products" | "offers";

export type ExplorerInitialState = {
  query?: string;
  platform?: string;
  productType?: string;
  stock?: string;
  sort?: SortMode;
  minPrice?: string;
  maxPrice?: string;
  viewMode?: ViewMode;
  scopeMode?: ScopeMode;
};

type PlatformOfferRow = {
  offer: RawOffer;
  product: CanonicalProduct;
};

type OfferListResponse = {
  rows: PlatformOfferRow[];
  total: number;
  limited: boolean;
  generatedAt: string;
};

const productTypeLabels: Record<string, string> = {
  全部: "全部",
  "订阅/会员": "订阅/会员",
  会员充值: "订阅/会员",
  成品账号: "成品账号",
  成品号: "成品账号",
  "邮箱/账号": "邮箱/账号",
  API额度: "API额度",
  "接码/验证": "接码/验证",
  虚拟卡: "虚拟卡",
  工具账号: "工具账号",
  其他: "其他",
};

const stockOptions = ["all", "available", "out_of_stock"] as const;
const sortOptions = ["available_price", "price", "updated", "channels"] as const;
const viewOptions = ["cards", "table"] as const;
const scopeOptions = ["products", "offers"] as const;

export function PriceExplorer({
  data,
  initialState = {},
}: {
  data: ExplorerData;
  initialState?: ExplorerInitialState;
}) {
  const [filtersRestored, setFiltersRestored] = useState(false);
  const [query, setQuery] = useState(initialState.query ?? "");
  const [platform, setPlatform] = useState(initialState.platform ?? "全部");
  const [productType, setProductType] = useState(initialState.productType ?? "全部");
  const [stock, setStock] = useState(initialState.stock ?? "all");
  const [sort, setSort] = useState<SortMode>(initialState.sort ?? "available_price");
  const [minPrice, setMinPrice] = useState(initialState.minPrice ?? "");
  const [maxPrice, setMaxPrice] = useState(initialState.maxPrice ?? "");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>(initialState.viewMode ?? "cards");
  const [scopeMode, setScopeMode] = useState<ScopeMode>(initialState.scopeMode ?? "products");
  const [offerResponse, setOfferResponse] = useState<OfferListResponse | null>(null);
  const [offersLoading, setOffersLoading] = useState(false);
  const [offersError, setOffersError] = useState<string | null>(null);

  useEffect(() => {
    if (window.location.pathname !== "/") return;

    const nextState = parseExplorerInitialState(new URLSearchParams(window.location.search));
    window.queueMicrotask(() => {
      setQuery(nextState.query ?? "");
      setPlatform(nextState.platform ?? "全部");
      setProductType(nextState.productType ?? "全部");
      setStock(nextState.stock ?? "all");
      setSort(nextState.sort ?? "available_price");
      setMinPrice(nextState.minPrice ?? "");
      setMaxPrice(nextState.maxPrice ?? "");
      setViewMode(nextState.viewMode ?? "cards");
      setScopeMode(nextState.scopeMode ?? "products");
      setFiltersRestored(true);
    });
  }, []);

  const deferredQuery = useDeferredValue(query);
  const { products, suggestions } = useMemo(() => {
    const min = minPrice ? Number(minPrice) : null;
    const max = maxPrice ? Number(maxPrice) : null;

    const filtered = data.products.filter((product) => {
      if (platform !== "全部" && product.platform !== platform) return false;
      if (productType !== "全部" && product.productType !== productType) return false;
      if (stock === "available" && product.inStockCount === 0) return false;
      if (stock === "out_of_stock" && product.outOfStockCount === 0) return false;

      if (min !== null || max !== null) {
        if (product.lowestPrice === null) return false;
        if (min !== null && product.lowestPrice < min) return false;
        if (max !== null && product.lowestPrice > max) return false;
      }

      return true;
    });

    function compare(a: ExplorerProductSummary, b: ExplorerProductSummary) {
      if (sort === "channels") return b.offerCount - a.offerCount;
      if (sort === "updated") return (b.latestSeenAt || "").localeCompare(a.latestSeenAt || "");
      if (sort === "price") {
        return (a.lowestPrice ?? Number.MAX_SAFE_INTEGER) - (b.lowestPrice ?? Number.MAX_SAFE_INTEGER);
      }

      const stockDelta = Number(b.inStockCount > 0) - Number(a.inStockCount > 0);
      if (stockDelta !== 0) return stockDelta;

      const trustDelta = productSortPenalty(a) - productSortPenalty(b);
      if (trustDelta !== 0) return trustDelta;

      return (a.lowestPrice ?? Number.MAX_SAFE_INTEGER) - (b.lowestPrice ?? Number.MAX_SAFE_INTEGER);
    }

    if (!deferredQuery.trim()) return { products: filtered.sort(compare), suggestions: [] };
    const matches = searchProducts(filtered, deferredQuery);
    if (sort !== "available_price") {
      matches.sort((a, b) => Number(a.offerOnly) - Number(b.offerOnly) || compare(a.product, b.product));
    }
    return {
      products: matches.map(({ product }) => product),
      suggestions: matches.filter((match) => !match.offerOnly).slice(0, 8).map(({ product }) => product),
    };
  }, [data.products, deferredQuery, maxPrice, minPrice, platform, productType, sort, stock]);

  const totalAvailable = data.products.reduce((sum, product) => sum + product.inStockCount, 0);
  const totalOutOfStock = data.products.reduce((sum, product) => sum + product.outOfStockCount, 0);
  const showingOffers = scopeMode === "offers";
  const activeFilters = buildActiveFilters({ platform, productType, stock, minPrice, maxPrice });
  if (query.trim()) activeFilters.unshift(query.trim());
  const platformOffers = offerResponse?.rows ?? [];
  const resultCount = showingOffers ? offerResponse?.total ?? 0 : products.length;
  const explorerQueryString = useMemo(
    () =>
      buildExplorerSearchParams({
        query,
        platform,
        productType,
        stock,
        sort,
        minPrice,
        maxPrice,
        viewMode,
        scopeMode,
      }).toString(),
    [maxPrice, minPrice, platform, productType, query, scopeMode, sort, stock, viewMode],
  );

  useEffect(() => {
    // Do not overwrite the return URL with defaults before the filters are restored.
    if (!filtersRestored || window.location.pathname !== "/") return;

    const next = new URLSearchParams(window.location.search);
    for (const key of ["q", "platform", "type", "stock", "sort", "min", "max", "view", "scope"]) next.delete(key);
    new URLSearchParams(explorerQueryString).forEach((value, key) => next.set(key, value));
    const nextUrl = next.size ? `/?${next}` : "/";
    const currentUrl = `${window.location.pathname}${window.location.search}`;

    if (currentUrl !== nextUrl) {
      window.history.replaceState(null, "", nextUrl + window.location.hash);
    }
  }, [explorerQueryString, filtersRestored]);

  useEffect(() => {
    if (!showingOffers) return;

    const controller = new AbortController();

    async function loadOffers() {
      setOffersLoading(true);
      setOffersError(null);

      try {
        const response = await fetch(`/api/offers?${explorerQueryString}`, {
          signal: controller.signal,
        });

        if (!response.ok) throw new Error("报价加载失败");

        setOfferResponse((await response.json()) as OfferListResponse);
      } catch (error) {
        if (controller.signal.aborted) return;
        setOffersError(error instanceof Error ? error.message : "报价加载失败");
        setOfferResponse(null);
      } finally {
        if (!controller.signal.aborted) setOffersLoading(false);
      }
    }

    loadOffers();

    return () => controller.abort();
  }, [explorerQueryString, showingOffers]);

  function resetFilters() {
    setQuery("");
    setPlatform("全部");
    setProductType("全部");
    setStock("all");
    setSort("available_price");
    setMinPrice("");
    setMaxPrice("");
  }

  const hrefFor = (slug: string) => productDetailHref(slug, explorerQueryString);

  return (
    <div className="explorer">
      <header className="explorer-nav">
        <div className="explorer-width">
          <Link href="/" aria-label="可乐AI比价 首页"><AppLogo /></Link>
          <div className="explorer-links">
            <FeedbackLink compact />
            <button onClick={() => window.dispatchEvent(new Event("open-submission-floater"))}>
              <Plus size={17} />提交渠道
            </button>
          </div>
        </div>
      </header>

      <main className="explorer-width">
        <InteractiveProductShowcase products={data.products} hrefFor={hrefFor}>
          <div className="hero-copy">
            <div className="explorer-updated">
              <span />{!data.configured && "内置演示数据 · "}最近更新 <RelativeTime value={data.generatedAt} />
            </div>
            <h1>AI 订阅，一站比价</h1>
            <p>汇集多平台渠道报价，快速找到有货最低价。</p>
            <ProductSearch query={query} setQuery={setQuery} hrefFor={hrefFor}
              suggestions={suggestions} resultsQuery={deferredQuery} />
          </div>
        </InteractiveProductShowcase>

        <dl className="explorer-stats" aria-label="全站报价统计">
          <div><dt><Package />标准商品</dt><dd>{number(data.products.length)}</dd></div>
          <div><dt><Database />报价总数</dt><dd>{number(data.offerTotal + totalOutOfStock)}</dd></div>
          <div><dt><CheckCircle2 />有货</dt><dd>{number(totalAvailable)}</dd></div>
          <div><dt><CircleOff />缺货</dt><dd>{number(totalOutOfStock)}</dd></div>
        </dl>

        <section id="catalog" aria-label="商品比价">
          <nav className="catalog-platforms" aria-label="按平台筛选">
            {["全部", ...platformOptions].map((item) => (
              <button key={item} aria-pressed={platform === item}
                onClick={(event) => {
                  setPlatform(item);
                  event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                }}>
                {item === "全部" ? <Layers3 size={17} /> : <PlatformMark platform={item} />}{item}
              </button>
            ))}
          </nav>

          <div className="catalog-toolbar">
            <div className="catalog-scope">
              <button aria-pressed={!showingOffers} onClick={() => setScopeMode("products")}>标准商品</button>
              <button aria-pressed={showingOffers} onClick={() => setScopeMode("offers")}>全部报价</button>
              <span role="status">{showingOffers && offersLoading ? "加载中" : `共 ${number(resultCount)} ${showingOffers ? "条" : "个"}`}</span>
            </div>
            <div className="catalog-controls">
              <button aria-expanded={filtersOpen} aria-controls="catalog-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                <SlidersHorizontal size={16} />筛选{activeFilters.length > 0 && <b>{activeFilters.length}</b>}
              </button>
              <label>
                <ArrowUpDown size={15} />
                <select aria-label="排序方式" value={sort} onChange={(e) => setSort(e.target.value as SortMode)}>
                  <option value="available_price">{query.trim() && !showingOffers ? "相关度优先" : "有货优先"}</option>
                  <option value="price">价格升序</option>
                  <option value="updated">最近更新</option>
                  <option value="channels">{showingOffers ? "渠道名称" : "渠道数量"}</option>
                </select>
                <ChevronDown size={14} />
              </label>
              {!showingOffers && (
                <div role="group" aria-label="展示方式">
                  <button aria-pressed={viewMode === "cards"} aria-label="卡片" title="卡片" onClick={() => setViewMode("cards")}><LayoutGrid size={17} /></button>
                  <button aria-pressed={viewMode === "table"} aria-label="表格" title="表格" onClick={() => setViewMode("table")}><Table2 size={17} /></button>
                </div>
              )}
            </div>
          </div>
          {activeFilters.length > 0 && (
            <div className="catalog-active">
              {activeFilters.map((label, index) => <span key={index}>{label}</span>)}
              <button onClick={resetFilters}><X size={14} />清空筛选</button>
            </div>
          )}

          <div className="catalog-filters" id="catalog-filters" hidden={!filtersOpen}>
            <label>商品类型
              <select value={productType} onChange={(e) => setProductType(e.target.value)}>
                {["全部", ...productTypeOptions].map((item) => <option key={item} value={item}>{productTypeLabels[item] || item}</option>)}
              </select>
            </label>
            <label>库存
              <select value={stock} onChange={(e) => setStock(e.target.value)}>
                <option value="all">全部库存</option>
                <option value="available">有货</option>
                <option value="out_of_stock">含缺货渠道</option>
              </select>
            </label>
            <label>最低价<input type="number" min="0" step="any" inputMode="decimal" placeholder="¥ 不限" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} /></label>
            <label>最高价<input type="number" min="0" step="any" inputMode="decimal" placeholder="¥ 不限" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} /></label>
            <button onClick={resetFilters}>重置筛选</button>
          </div>

          {showingOffers ? (
            offersLoading ? <EmptyState text="正在加载报价" /> :
            offersError ? <EmptyState text={offersError} /> :
            platformOffers.length ? (
              <>
                {offerResponse?.limited && (
                  <p className="catalog-note">共 {offerResponse.total} 条报价，先展示前 {platformOffers.length} 条。可继续缩小筛选范围。</p>
                )}
                <PlatformOfferTable rows={platformOffers} />
              </>
            ) : <EmptyState text="没有符合条件的报价，请放宽筛选条件。" />
          ) : !products.length ? (
            <EmptyState text="没有符合条件的商品，请放宽筛选条件。" />
          ) : viewMode === "cards" ? (
            <div className="catalog-grid">
              {products.map((product) => <Listing key={product.id} product={product} href={hrefFor(product.slug)} />)}
            </div>
          ) : <ProductTable products={products} hrefFor={hrefFor} />}
        </section>
      </main>
      <footer className="explorer-width">
        最低价只统计有货报价，缺货渠道可在商品页展开查看。价格、库存和售后规则以原平台为准。
      </footer>
    </div>
  );
}

const number = (value: number) => value.toLocaleString("zh-CN");

function RelativeTime({ value }: { value: string | null | undefined }) {
  return <time suppressHydrationWarning dateTime={value ?? undefined} title={value ?? undefined}>{formatRelativeTime(value)}</time>;
}

function PlatformMark({ platform }: { platform: string }) {
  return <span className="platform-mark" data-brand={platform}><BrandIcon platform={platform} /></span>;
}

function highlightPattern(query: string) {
  const terms = searchTerms(query).sort((a, b) => b.length - a.length);
  const pattern = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`(${pattern})`, "gi");
}

function ProductSearch({ query, setQuery, suggestions, resultsQuery, hrefFor }: {
  query: string;
  resultsQuery: string;
  setQuery: (value: string) => void;
  suggestions: ExplorerProductSummary[];
  hrefFor: (slug: string) => string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const expanded = open && !!query.trim();
  const pending = resultsQuery !== query;
  const selected = expanded && !pending ? suggestions[active] : undefined;
  const pattern = useMemo(() => highlightPattern(resultsQuery), [resultsQuery]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  useEffect(() => {
    if (!expanded) return;
    function onPointerDown(event: PointerEvent) {
      if (!form.current?.contains(event.target as Node)) close();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [expanded]);

  useEffect(() => {
    if (selected) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
    else list.current?.scrollTo(0, 0);
  }, [active, selected, resultsQuery]);

  function choose(product: ExplorerProductSummary) {
    close();
    router.push(hrefFor(product.slug));
  }

  return (
    <form className="explorer-search" role="search" ref={form} onSubmit={(event) => {
      event.preventDefault();
      if (selected) return choose(selected);
      close();
      document.getElementById("catalog")?.scrollIntoView();
    }}>
      <Search size={21} />
      <input aria-label="搜索商品、平台或渠道" type="search" placeholder="搜索商品、平台或渠道"
        role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={expanded ? "search-suggestions" : undefined}
        aria-activedescendant={selected ? `suggestion-${selected.slug}` : undefined}
        value={query} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={close}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          if (pending || !suggestions.length) return;
          event.preventDefault();
          setOpen(true);
          const count = suggestions.length;
          setActive(event.key === "ArrowDown" ? (active + 1) % count : active <= 0 ? count - 1 : active - 1);
        }} />
      <button type="submit">搜索</button>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {expanded && !pending && `“${query.trim()}”有 ${suggestions.length} 条商品建议`}
      </span>
      {expanded && (
        <div className="explorer-suggestions" id="search-suggestions" role="listbox" aria-label="商品建议"
          ref={list} aria-busy={pending} onMouseDown={(event) => event.preventDefault()}>
          {suggestions.map((product, index) => (
            <div key={product.id} id={`suggestion-${product.slug}`} role="option" aria-selected={index === active}
              className="explorer-suggestion" data-sold={!product.inStockCount} onClick={() => !pending && choose(product)}>
              <PlatformMark platform={product.platform} />
              <div>
                <strong>{product.displayName.split(pattern).map((part, i) =>
                  i % 2 ? <mark key={i}>{part}</mark> : part,
                )}</strong>
                <small>{productTypeLabels[product.productType] || product.productType}</small>
              </div>
              <b>{product.inStockCount ? formatCurrency(product.lowestPrice, product.lowestOffer?.currency) : "缺货"}</b>
            </div>
          ))}
          {!pending && !suggestions.length && <div className="explorer-no-match" role="option" aria-disabled="true" aria-selected="false">
            没找到“{query.trim()}”相关商品
          </div>}
        </div>
      )}
    </form>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="catalog-empty" role="status"><List size={22} />{text}</div>;
}

function Stock({ available }: { available: boolean }) {
  return <span className={`catalog-stock ${available ? "ready" : "sold"}`}>{available ? "有货" : "缺货"}</span>;
}

// Prefetch on intent without downloading every detail route in the grid.
function ProductLink({ href, children, label }: { href: string; children: ReactNode; label?: string }) {
  const router = useRouter();
  const prepare = () => router.prefetch(href);
  return (
    <Link href={href} prefetch={false} onMouseEnter={prepare} onFocus={prepare} aria-label={label}>
      {children}
    </Link>
  );
}

function Listing({ product, href }: { product: ExplorerProductSummary; href: string }) {
  const offer = product.lowestOffer;
  const flags = offer ? collectOfferFlags(offer) : [];
  return (
    <article className="listing" data-brand={product.platform}>
      <div className="listing-name">
        <PlatformMark platform={product.platform} />
        <div><h2><ProductLink href={href}>{product.displayName}</ProductLink></h2><small>{product.platform} · {productTypeLabels[product.productType] || product.productType}</small></div>
        <Stock available={product.inStockCount > 0} />
      </div>
      <p className="listing-summary">{product.summary}</p>
      <div className="listing-price">
        <div>有货最低价<strong>{formatCurrency(product.lowestPrice, offer?.currency)}</strong></div>
        <ProductLink href={href} label={`查看${product.displayName}报价`}>查看报价 <ArrowUpRight size={16} /></ProductLink>
      </div>
      <div className="listing-counts">
        <span>有货 <b>{number(product.inStockCount)}</b></span>
        <span>缺货 <b>{number(product.outOfStockCount)}</b></span>
        <span>渠道 <b>{number(product.offerCount)}</b></span>
      </div>
      {offer && (
        <div className="listing-source">
          <span><Store size={14} />{sourceLabel(offer)} {flags.join(" ")}</span>
          <p title={offer.sourceTitle}>{offer.sourceTitle}</p>
        </div>
      )}
      <div className="listing-time"><Clock3 size={13} />更新于 <RelativeTime value={product.latestSeenAt} /></div>
    </article>
  );
}

function ProductTable({ products, hrefFor }: { products: ExplorerProductSummary[]; hrefFor: (slug: string) => string }) {
  return (
    <div className="catalog-table" role="region" aria-label="商品报价表，可横向滚动" tabIndex={0}>
      <table>
        <thead><tr>{["标准商品", "平台", "类型", "最低价", "库存", "渠道", "最低渠道", "最近更新", "操作"].map((key) => <th scope="col" key={key}>{key}</th>)}</tr></thead>
        <tbody>{products.map((product) => {
          const offer = product.lowestOffer;
          const href = hrefFor(product.slug);
          return (
            <tr key={product.id}>
              <td><ProductLink href={href}><PlatformMark platform={product.platform} />{product.displayName}</ProductLink><small>{product.spec}</small></td>
              <td>{product.platform}</td>
              <td>{productTypeLabels[product.productType] || product.productType}</td>
              <td><strong>{formatCurrency(product.lowestPrice, offer?.currency)}</strong><Stock available={product.inStockCount > 0} /></td>
              <td>有货 {product.inStockCount}<small>缺货 {product.outOfStockCount}</small></td>
              <td>{product.offerCount}</td>
              <td>{offer ? sourceLabel(offer) : "未记录"}<small>{offer?.sourceTitle || "暂无原始商品名"}</small></td>
              <td><RelativeTime value={product.latestSeenAt} /></td>
              <td><ProductLink href={href} label={`查看${product.displayName}报价`}>查看 <ArrowUpRight size={15} /></ProductLink></td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function PlatformOfferTable({ rows }: { rows: PlatformOfferRow[] }) {
  return (
    <div className="catalog-table catalog-offers">
      <table aria-label="渠道报价">
        <thead><tr>{["状态", "平台", "渠道", "原始商品名", "价格", "最近确认", "操作"].map((key) => <th scope="col" key={key}>{key}</th>)}</tr></thead>
        <tbody>{rows.map(({ offer, product }) => {
          const available = isAvailable(offer);
          return (
            <tr key={offer.id}>
              <td><Stock available={available} /></td>
              <td><span className="offer-platform"><PlatformMark platform={product.platform} />{product.platform}</span><small>{product.displayName}</small></td>
              <td>{sourceLabel(offer)}<small>{sourceSecondaryLabel(offer)}</small></td>
              <td>{offer.sourceTitle}</td>
              <td><strong>{formatCurrency(offer.price, offer.currency)}</strong></td>
              <td><RelativeTime value={offerTimestamp(offer)} /></td>
              <td><a href={offer.url} target="_blank" rel="noopener noreferrer">{available ? "前往购买" : "查看"}<ArrowUpRight size={15} /></a></td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function productDetailHref(slug: string, returnQuery: string): string {
  const path = `/products/${slug}`;
  return returnQuery ? `${path}?back=${encodeURIComponent(returnQuery)}` : path;
}

function buildExplorerSearchParams({
  query,
  platform,
  productType,
  stock,
  sort,
  minPrice,
  maxPrice,
  viewMode,
  scopeMode,
}: Required<ExplorerInitialState>): URLSearchParams {
  const params = new URLSearchParams();
  const normalizedQuery = query.trim();

  if (normalizedQuery) params.set("q", normalizedQuery);
  if (platform !== "全部") params.set("platform", platform);
  if (productType !== "全部") params.set("type", productType);
  if (stock !== "all") params.set("stock", stock);
  if (sort !== "available_price") params.set("sort", sort);
  if (minPrice) params.set("min", minPrice);
  if (maxPrice) params.set("max", maxPrice);
  if (viewMode !== "cards") params.set("view", viewMode);
  if (scopeMode === "offers") params.set("scope", scopeMode);

  return params;
}

function productSortPenalty(product: ExplorerProductSummary): number {
  let penalty = 0;
  const text = `${product.displayName} ${product.platform} ${product.productType} ${product.spec}`.toLowerCase();

  if (product.platform === "其他" || product.productType === "其他" || text.includes("其他商品")) {
    penalty += 200;
  }

  return penalty;
}

function offerTimestamp(offer: RawOffer): string | null | undefined {
  return offer.verifiedAt || offer.lastSeenAt || offer.capturedAt || offer.sourceUpdatedAt;
}

function buildActiveFilters({
  platform,
  productType,
  stock,
  minPrice,
  maxPrice,
}: {
  platform: string;
  productType: string;
  stock: string;
  minPrice: string;
  maxPrice: string;
}): string[] {
  const filters: string[] = [];
  if (platform !== "全部") filters.push(platform);
  if (productType !== "全部") filters.push(productTypeLabels[productType] || productType);
  if (stock === "available") filters.push("有货");
  if (stock === "out_of_stock") filters.push("含缺货渠道");
  if (minPrice || maxPrice) filters.push(`¥${minPrice || "0"}-${maxPrice || "不限"}`);
  return filters;
}

function parseExplorerInitialState(params: URLSearchParams): ExplorerInitialState {
  return {
    query: params.get("q") || "",
    platform: pickParam(params.get("platform"), ["全部", ...platformOptions], "全部"),
    productType: pickParam(params.get("type"), ["全部", ...productTypeOptions], "全部"),
    stock: pickParam(params.get("stock"), stockOptions, "all"),
    sort: pickParam(params.get("sort"), sortOptions, "available_price"),
    minPrice: numericParam(params.get("min")),
    maxPrice: numericParam(params.get("max")),
    viewMode: pickParam(params.get("view"), viewOptions, "cards"),
    scopeMode: pickParam(params.get("scope"), scopeOptions, "products"),
  };
}

function pickParam<T extends string>(value: string | null, options: readonly T[], fallback: T): T {
  if (!value) return fallback;
  return options.includes(value as T) ? (value as T) : fallback;
}

function numericParam(value: string | null): string {
  if (!value) return "";
  const normalized = value.trim();
  if (!normalized || Number.isNaN(Number(normalized))) return "";
  return Number(normalized) >= 0 ? normalized : "";
}
