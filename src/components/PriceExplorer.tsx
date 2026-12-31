"use client";

import {
  ArrowUpDown, ArrowUpRight, CheckCircle2, ChevronDown, CircleOff, Clock3, Database,
  Layers3, LayoutGrid, List, Package, Search, SlidersHorizontal, Store, Table2, X,
  CodeXml, Smartphone, ChevronUp, Tags,
} from "lucide-react";
import { useOffers } from "./useOffers";
import { InteractiveProductShowcase } from "./InteractiveProductShowcase";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { spring } from "motion";
import { animate } from "motion/mini";
import { sourceLabel, sourceSecondaryLabel } from "@/components/offerLabels";
import { AppLogo } from "@/components/AppLogo";
import { BrandIcon } from "@/components/BrandIcon";
import { MarketActions } from "./MarketActions";
import NumberFlow from "@number-flow/react";
import { SiBreeze } from "./SiBreeze";
import { FeedbackChat } from "@/components/FeedbackChat";
import { OptionalSiPet } from "@/components/OptionalSiPet";
import {
  collectOfferFlags,
  inPriceRange,
  offerTimestamp,
  productTypeLabel,
  isAvailable,
  platformOptions,
  productTypeOptions,
} from "@/lib/offers";
import type { CanonicalProduct, ExplorerData, ExplorerProductSummary, RawOffer } from "@/lib/types";
import { searchProducts, searchTerms } from "@/lib/searchProducts";
import { formatCurrency, formatRelativeTime } from "@/lib/utils";

type SortMode = (typeof sortOptions)[number];
type ExplorerState = ReturnType<typeof parseExplorerInitialState>;

type PlatformOfferRow = {
  offer: RawOffer;
  product: CanonicalProduct;
};

type OfferListResponse = {
  rows: PlatformOfferRow[];
  total: number;
  limited: boolean;
  generatedAt: string;
  stale?: boolean;
};

const platforms = ["全部", ...platformOptions] as const;
const productTypes = ["全部", ...productTypeOptions] as const;
const stockOptions = ["all", "available", "out_of_stock"] as const;
const sortOptions = ["available_price", "price", "updated", "channels"] as const;
const viewOptions = ["cards", "table"] as const;
const scopeOptions = ["products", "offers"] as const;

export function PriceExplorer({ data }: { data: ExplorerData }) {
  const [filtersRestored, setFiltersRestored] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(() => parseExplorerInitialState(new URLSearchParams()));
  const { query, platform, productType, stock, sort, minPrice, maxPrice, viewMode, scopeMode } = filters;

  function updateFilters(patch: Partial<ExplorerState>) {
    setFilters((current) => ({ ...current, ...patch }));
  }

  function toggleExhibit() {
    const folded = document.documentElement.toggleAttribute("data-deck-folded");
    setCollapsed(folded);
    try {
      if (folded) sessionStorage.setItem("kele-deck-folded", "1");
      else sessionStorage.removeItem("kele-deck-folded");
    } catch { /* Still allow folding when storage is unavailable. */ }
  }

  useEffect(() => {
    if (window.location.pathname !== "/") return;

    const nextState = parseExplorerInitialState(new URLSearchParams(window.location.search));
    window.queueMicrotask(() => {
      setCollapsed(document.documentElement.hasAttribute("data-deck-folded"));
      setFilters(nextState);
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

      return inPriceRange(product.lowestPrice, min, max);
    });

    function compare(a: ExplorerProductSummary, b: ExplorerProductSummary) {
      if (sort === "channels") return (b.offerCount + b.outOfStockCount) - (a.offerCount + a.outOfStockCount);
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
  const platformCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of data.products) {
      counts.set(product.platform, (counts.get(product.platform) ?? 0) + 1);
    }
    return counts;
  }, [data.products]);
  const showingOffers = scopeMode === "offers";
  const scope = useRef<HTMLDivElement>(null);
  const previousScope = useRef(scopeMode);
  const rail = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const changed = previousScope.current !== scopeMode;
    previousScope.current = scopeMode;
    if (!changed) return;
    const line = scope.current?.querySelector<HTMLElement>(".scope-line");
    const source = scope.current?.querySelector<HTMLElement>('[aria-pressed="false"]');
    if (!line?.parentElement || !source || !filtersRestored || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const offset = source.offsetLeft - line.parentElement.offsetLeft;
    const slide = animate(line, {
      transform: [`translateX(${offset}px)`, "translateX(0px)"],
    }, { type: spring, stiffness: 580, damping: 34, mass: 0.78 });
    return () => slide.cancel();
  }, [scopeMode, filtersRestored]);

  useEffect(() => {
    const nav = rail.current;
    if (!nav) return;
    // Restore a platform near the end of the list without moving the page vertically.
    function centerSelection() {
      const selected = nav?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (nav && selected && nav.scrollWidth > nav.clientWidth) {
        nav.scrollLeft = selected.offsetLeft - (nav.clientWidth - selected.offsetWidth) / 2;
      }
    }
    centerSelection();
    const observer = new ResizeObserver(centerSelection);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [platform]);
  const activeFilters = buildActiveFilters(filters);
  const explorerQueryString = useMemo(() => buildExplorerSearchParams(filters).toString(), [filters]);
  const { data: offerResponse, loading: offersLoading, error: offersError, reload } = useOffers<OfferListResponse>(
    `/api/offers?${explorerQueryString}`, showingOffers, "catalog",
  );
  const platformOffers = offerResponse?.rows ?? [];
  const resultCount = showingOffers ? offerResponse?.total ?? 0 : products.length;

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

  function resetFilters() {
    setFilters({ ...parseExplorerInitialState(new URLSearchParams()), viewMode, scopeMode });
  }

  function jumpToCatalog() {
    document.getElementById("catalog")?.scrollIntoView({ block: "start" });
  }

  const hrefFor = (slug: string) => productDetailHref(slug, explorerQueryString);

  return (
    <div className="explorer" data-home-ready={filtersRestored &&
      (!showingOffers || (!offersLoading && Boolean(offerResponse || offersError)))}>
      <header className="explorer-nav">
        <div className="explorer-width">
          <Link href="/" aria-label="可乐AI比价 首页"><AppLogo /></Link>
          <ProductSearch query={query} setQuery={(query) => updateFilters({ query })} hrefFor={hrefFor}
            suggestions={suggestions} resultsQuery={deferredQuery} />
          <MarketActions />
        </div>
      </header>

      <main className="explorer-width">
        <div className="market-summary">
          <InteractiveProductShowcase products={data.products} hrefFor={hrefFor}>
            <SiBreeze />
            <div className="hero-copy">
              <div className="explorer-updated">
                <span />{!data.configured && "内置演示数据 · "}最近更新 <RelativeTime value={data.generatedAt} />
                {(data.stale || (showingOffers && offerResponse?.stale)) && <small>数据可能不是最新</small>}
              </div>
              <h1>AI 订阅，<em>一站比价</em></h1>
              <p>对比各渠道的价格与库存，直达有货最低价。</p>
              <dl className="explorer-stats" aria-label="全站报价统计">
                <div><dt><Package />标准商品</dt><dd>{number(data.products.length)}</dd></div>
                <div><dt><Database />报价总数</dt><dd>{number(data.offerTotal + totalOutOfStock)}</dd></div>
                <div><dt><CheckCircle2 />有货</dt><dd>{number(totalAvailable)}</dd></div>
                <div><dt><CircleOff />缺货</dt><dd>{number(totalOutOfStock)}</dd></div>
              </dl>
            </div>
          </InteractiveProductShowcase>
          {data.products.length > 0 && (
            <button className="exhibit-toggle" type="button" aria-expanded={!collapsed}
              aria-controls="market-deck" onClick={toggleExhibit}>
              {collapsed ? "展开展台" : "收起展台"}<ChevronUp size={14} />
            </button>
          )}
        </div>

        <section id="catalog" aria-label="商品比价">
          <nav ref={rail} className="catalog-platforms" aria-label="按平台筛选">
            <h2>平台分类</h2>
            {platforms.map((item) => (
              <button key={item} aria-pressed={platform === item}
                onClick={() => {
                  updateFilters({ platform: item });
                  if (document.getElementById("catalog")!.getBoundingClientRect().top < 0) jumpToCatalog();
                }}>
                {item === "全部" ? <Layers3 size={18} /> : <PlatformMark platform={item} />}
                {item === "全部" ? "全部平台" : item}
                <small aria-hidden="true">{item === "全部" ? data.products.length : platformCounts.get(item) ?? 0}</small>
              </button>
            ))}
          </nav>
          <div className="catalog-results">
            <div className="catalog-toolbar">
              <div className="catalog-scope" ref={scope}>
                <button aria-pressed={!showingOffers} onClick={() => updateFilters({ scopeMode: "products" })}>
                  <Package size={16} />标准商品{!showingOffers && <i className="scope-line" aria-hidden />}
                </button>
                <button aria-pressed={showingOffers} onClick={() => updateFilters({ scopeMode: "offers" })}>
                  <Tags size={16} />全部报价{showingOffers && <i className="scope-line" aria-hidden />}
                </button>
                <span role="status">{showingOffers && offersLoading ? "加载中" : (
                  <>共 <NumberFlow value={resultCount} locales="zh-CN" transformTiming={{ duration: 280 }} /> {showingOffers ? "条" : "个"}</>
                )}</span>
              </div>
              <div className="catalog-controls">
                <button aria-expanded={filtersOpen} aria-controls="catalog-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                  <SlidersHorizontal size={16} />筛选{activeFilters.length > 0 && <b>{activeFilters.length}</b>}
                </button>
                <label>
                  <ArrowUpDown size={15} />
                  <select aria-label="排序方式" value={sort} onChange={(e) => updateFilters({ sort: e.target.value as SortMode })}>
                    <option value="available_price">{query.trim() && !showingOffers ? "相关度优先" : "有货优先"}</option>
                    <option value="price">价格升序</option>
                    <option value="updated">最近更新</option>
                    <option value="channels">{showingOffers ? "渠道名称" : "报价数量"}</option>
                  </select>
                  <ChevronDown size={14} />
                </label>
                {!showingOffers && (
                  <div role="group" aria-label="展示方式">
                    <button aria-pressed={viewMode === "cards"} aria-label="卡片" title="卡片" onClick={() => updateFilters({ viewMode: "cards" })}><LayoutGrid size={17} /></button>
                    <button aria-pressed={viewMode === "table"} aria-label="表格" title="表格" onClick={() => updateFilters({ viewMode: "table" })}><Table2 size={17} /></button>
                  </div>
                )}
              </div>
            </div>
            {activeFilters.length > 0 && (
              <div className="catalog-active">
                {activeFilters.map(({ label, clear }, index) => (
                  <button key={index} className="active-filter" aria-label={`移除筛选 ${label}`} onClick={() => updateFilters(clear)}>
                    {label}<X size={13} />
                  </button>
                ))}
                <button onClick={resetFilters}><X size={14} />清空筛选</button>
              </div>
            )}

            <div className="catalog-filters" id="catalog-filters" hidden={!filtersOpen}>
              <label>商品类型
                <select value={productType} onChange={(e) => updateFilters({ productType: e.target.value as ExplorerState["productType"] })}>
                  {productTypes.map((item) => <option key={item} value={item}>{productTypeLabel(item)}</option>)}
                </select>
              </label>
              <label>库存
                <select value={stock} onChange={(e) => updateFilters({ stock: e.target.value as ExplorerState["stock"] })}>
                  <option value="all">全部库存</option>
                  <option value="available">有货</option>
                  <option value="out_of_stock">含缺货渠道</option>
                </select>
              </label>
              <label>最低价<input type="number" min="0" step="any" inputMode="decimal" placeholder="¥ 不限" value={minPrice} onChange={(e) => updateFilters({ minPrice: e.target.value })} /></label>
              <label>最高价<input type="number" min="0" step="any" inputMode="decimal" placeholder="¥ 不限" value={maxPrice} onChange={(e) => updateFilters({ maxPrice: e.target.value })} /></label>
              <button onClick={resetFilters}>重置筛选</button>
            </div>

            {showingOffers ? (
              offersLoading ? <EmptyState text="正在加载报价" /> :
              offersError ? <EmptyState text={offersError} action={reload} label="重新加载" /> :
              platformOffers.length ? (
                <>
                  {offerResponse?.limited && (
                    <p className="catalog-note">共 {offerResponse.total} 条报价，先展示前 {platformOffers.length} 条。可继续缩小筛选范围。</p>
                  )}
                  <PlatformOfferTable rows={platformOffers} />
                </>
              ) : <EmptyState text="没有符合条件的报价" action={resetFilters} label="清空筛选" />
            ) : !products.length ? (
              <EmptyState text="没有符合条件的商品" action={resetFilters} label="清空筛选" />
            ) : viewMode === "cards" ? (
              <div className="catalog-grid">
                {products.map((product) => <Listing key={product.id} product={product} href={hrefFor(product.slug)} />)}
              </div>
            ) : <ProductTable products={products} hrefFor={hrefFor} />}
          </div>
        </section>
      </main>
      <footer className="explorer-width">
        最低价只统计有货报价，缺货渠道可在商品页展开查看。价格、库存和售后规则以原平台为准。
      </footer>
      <FeedbackChat />
      <OptionalSiPet />
    </div>
  );
}

const number = (value: number) => value.toLocaleString("zh-CN");

function RelativeTime({ value }: { value: string | null | undefined }) {
  return <time suppressHydrationWarning dateTime={value ?? undefined} title={value ?? undefined}>{formatRelativeTime(value)}</time>;
}

function PlatformMark({ platform }: { platform: string }) {
  return <span className="platform-mark" data-brand={platform}>
    {platform === "接码" ? <Smartphone size={18} /> : platform === "API/CDK" ? <CodeXml size={18} /> : <BrandIcon platform={platform} />}
  </span>;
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
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || event.altKey || document.querySelector("dialog[open]")) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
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
      input.current?.blur();
      document.getElementById("catalog")?.scrollIntoView();
    }}>
      <Search size={21} />
      <input ref={input} aria-keyshortcuts="Control+k Meta+k" aria-label="搜索商品、平台或渠道" type="search" placeholder="搜索商品、平台或渠道"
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
      {!query && <kbd aria-hidden="true">Ctrl K</kbd>}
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
                <small>{productTypeLabel(product.productType)}</small>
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

function EmptyState({ text, action, label }: { text: string; action?: () => void; label?: string }) {
  return <div className="catalog-empty" role="status"><List size={22} />{text}
    {action && <button onClick={action}>{label}</button>}
  </div>;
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
        <div><h2><ProductLink href={href}>{product.displayName}</ProductLink></h2><small>{product.platform} · {productTypeLabel(product.productType)}</small></div>
        <Stock available={product.inStockCount > 0} />
      </div>
      <p className="listing-summary" title={product.summary}>{product.summary}</p>
      <div className="listing-price">
        <div>有货最低价<strong>{formatCurrency(product.lowestPrice, offer?.currency)}</strong></div>
        <ProductLink href={href} label={`查看报价，${product.displayName}`}>查看报价 <ArrowUpRight size={16} /></ProductLink>
      </div>
      <div className="listing-counts">
        <span>有货 <b>{number(product.inStockCount)}</b></span>
        <span>缺货 <b>{number(product.outOfStockCount)}</b></span>
        <span>报价 <b>{number(product.offerCount + product.outOfStockCount)}</b></span>
      </div>
      <div className="listing-meta">
        {offer && (
          <div className="listing-source">
            <span><Store size={14} />{sourceLabel(offer)} {flags.join(" ")}</span>
            <p title={offer.sourceTitle}>{offer.sourceTitle}</p>
          </div>
        )}
        <div className="listing-time"><Clock3 size={13} /><RelativeTime value={product.latestSeenAt} /></div>
      </div>
    </article>
  );
}

function ProductTable({ products, hrefFor }: { products: ExplorerProductSummary[]; hrefFor: (slug: string) => string }) {
  return (
    <div className="catalog-table" role="region" aria-label="商品报价表" tabIndex={0}>
      <table>
        <thead><tr>{["标准商品", "平台", "类型", "最低价", "库存", "报价数", "最低渠道", "最近更新", "操作"].map((key) => <th scope="col" key={key}>{key}</th>)}</tr></thead>
        <tbody>{products.map((product) => {
          const offer = product.lowestOffer;
          const href = hrefFor(product.slug);
          return (
            <tr key={product.id}>
              <td><ProductLink href={href}><PlatformMark platform={product.platform} />{product.displayName}</ProductLink><small>{product.spec}</small></td>
              <td>{product.platform}</td>
              <td>{productTypeLabel(product.productType)}</td>
              <td><strong>{formatCurrency(product.lowestPrice, offer?.currency)}</strong><Stock available={product.inStockCount > 0} /></td>
              <td>有货 {product.inStockCount}<small>缺货 {product.outOfStockCount}</small></td>
              <td>{product.offerCount + product.outOfStockCount}</td>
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
  // A partially scrolled catalog can otherwise leave the new title above the sticky bar.
  return (returnQuery ? `${path}?back=${encodeURIComponent(returnQuery)}` : path) + "#top";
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
}: ExplorerState): URLSearchParams {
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
  const text = `${product.displayName} ${product.platform} ${product.productType} ${product.spec}`.toLowerCase();

  if (product.platform === "其他" || product.productType === "其他" || text.includes("其他商品")) {
    return 200;
  }

  return 0;
}

function buildActiveFilters({ query, platform, productType, stock, minPrice, maxPrice }: ExplorerState) {
  const filters: { label: string; clear: Partial<ExplorerState> }[] = [];
  if (query.trim()) filters.push({ label: query.trim(), clear: { query: "" } });
  if (platform !== "全部") filters.push({ label: platform, clear: { platform: "全部" } });
  if (productType !== "全部") filters.push({ label: productTypeLabel(productType), clear: { productType: "全部" } });
  if (stock !== "all") filters.push({ label: stock === "available" ? "有货" : "含缺货渠道", clear: { stock: "all" } });
  if (minPrice || maxPrice) filters.push({ label: `¥${minPrice || "0"}–${maxPrice || "不限"}`, clear: { minPrice: "", maxPrice: "" } });
  return filters;
}

function parseExplorerInitialState(params: URLSearchParams) {
  return {
    query: params.get("q") || "",
    platform: pickParam(params.get("platform"), platforms, "全部"),
    productType: pickParam(params.get("type"), productTypes, "全部"),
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
