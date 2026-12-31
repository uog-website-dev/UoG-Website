"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { publicFetchInit, usePublicSiteBranding } from "@uog/ui";
import { catalogueLabel, PublicGebeyaHero } from "@/public-gebeya-hero";
import { openPaymentGateway, rememberPayment, storedKey as storedPayKey } from "@/public-pay-shared";
import { PageBanner } from "@/public-motion";

const API = "/api/v1/site-context/gebeya";
const CART_KEY = "uoggebeya.cart";
const ORDER_KEY = "uoggebeya.orders";
const CONTENT = 1280;

interface Settings {
  store_name: string; tagline: string; currency: string; pickup_enabled: boolean; pickup_instructions: string;
  transfer_enabled: boolean; transfer_account_name: string; transfer_account_number: string; transfer_instructions: string;
}
interface Category { id: string; name: string; slug: string; description: string; product_count?: number; preview_image_url?: string }
interface Variant { id: string; name: string; color: string; size: string; image_url: string; price: string; available: number | null }
interface Product {
  id: string; name: string; slug: string; kind: string; kind_label: string; summary: string; description?: string; price: string;
  preview_image_url: string; preview_video_url: string; gallery?: string[]; in_stock: boolean; available: number | null;
  category: Category; has_variants: boolean; variants?: Variant[];
}
interface CartLine { slug: string; name: string; variant?: string; variantName?: string; color?: string; size?: string; price: string; quantity: number; image: string; kind?: string; available?: number | null }
const MAX_LINE = 20;
const COLOR_SWATCH: Record<string, string> = { navy: "#0b3a6e", white: "#f7f8fa", black: "#1b1f24", gold: "#c4a035", green: "#1f7a4d", red: "#b42318", blue: "#1d4e89" };
interface PayMethod { id: string; display_name: string; description: string; flow: string; is_test?: boolean }
interface Order {
  reference: string; status: string; status_label: string; total: string; currency: string; fulfillment: string; pickup_code: string;
  submitted_reference: string; can_cancel: boolean; can_submit_reference: boolean; access_key?: string; payment_access_key?: string;
  payment?: { flow?: string; merchant_reference: string; status: string; amount: string; currency: string; method: string; receipt_number: string; is_test: boolean } | null;
  items: { product_name: string; variant_name: string; quantity: number; line_total: string; download_url?: string }[];
}

const FULFILLMENT: Record<string, string> = { PICKUP: "Campus pickup", TRANSFER: "Bank transfer", DIGITAL: "Digital delivery" };
const cardSx = { bgcolor: "background.paper", border: 1, borderColor: "divider", borderRadius: 3, overflow: "hidden" } as const;

function money(amount: string, currency = "ETB") {
  const value = Number(amount);
  return Number.isFinite(value) ? `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${currency} ${amount}`;
}

function stockCap(available: number | null | undefined) {
  if (available == null) return MAX_LINE;
  return Math.max(0, Math.min(MAX_LINE, available));
}

function optionText(line: { variantName?: string; color?: string; size?: string }) {
  const parts = [line.color, line.size].filter(Boolean);
  return parts.length ? parts.join(" · ") : (line.variantName || "");
}

function galleryFor(product: Product, variant?: Variant) {
  const urls = [variant?.image_url, product.preview_image_url, ...(product.gallery ?? []), ...(product.variants ?? []).map((item) => item.image_url)];
  return urls.filter((url, index, rows) => Boolean(url) && rows.indexOf(url) === index);
}

async function refreshCart(lines: CartLine[]) {
  const next: CartLine[] = [];
  const notes: string[] = [];
  for (const line of lines) {
    const result = await gebeyaFetch<Product>(`/products/${line.slug}/`);
    if (!result.ok && result.status !== 404) throw new Error("Stock check failed");
    if (!result.ok || !result.body) { notes.push(`${line.name} is no longer available.`); continue; }
    const product = result.body;
    const variant = line.variant ? product.variants?.find((item) => item.id === line.variant) : undefined;
    if (product.has_variants && !variant) { notes.push(`${line.name} needs a colour or size again.`); continue; }
    const available = variant ? variant.available : product.available;
    const cap = stockCap(available);
    if (cap < 1) { notes.push(`${line.name}${variant ? ` (${variant.name})` : ""} is out of stock.`); continue; }
    if (line.price !== (variant?.price || product.price)) notes.push(`The price of ${product.name} changed. Check your total before ordering.`);
    const quantity = Math.min(line.quantity, cap);
    if (quantity < line.quantity) notes.push(`${line.name} was reduced to ${quantity} because that is all that is available.`);
    next.push({
      ...line,
      name: product.name,
      price: variant?.price || product.price,
      quantity,
      available,
      image: variant?.image_url || product.preview_image_url || line.image,
      variantName: variant?.name || line.variantName,
      color: variant?.color || line.color,
      size: variant?.size || line.size,
      kind: product.kind,
    });
  }
  return { lines: next, notes };
}

async function gebeyaFetch<T>(path: string, init: RequestInit = {}, key?: string): Promise<{ ok: boolean; status: number; body: T | null }> {
  const base = publicFetchInit();
  const headers: Record<string, string> = { ...(base.headers as Record<string, string>), ...(init.headers as Record<string, string> | undefined) };
  if (init.body) headers["Content-Type"] = "application/json";
  if (key) headers["X-UoGGebeya-Key"] = key;
  const response = await fetch(`${API}${path}`, { ...base, ...init, headers, cache: "no-store" }).catch(() => null);
  if (!response) return { ok: false, status: 0, body: null };
  const body = (await response.json().catch(() => null)) as T | null;
  return { ok: response.ok, status: response.status, body };
}

function readCart(): CartLine[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CART_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function writeCart(lines: CartLine[]) {
  window.localStorage.setItem(CART_KEY, JSON.stringify(lines));
  window.dispatchEvent(new Event("uoggebeya-cart"));
}

function remember(reference: string, key: string) {
  const rows = storedOrders().filter((row) => row.reference !== reference);
  window.localStorage.setItem(ORDER_KEY, JSON.stringify([{ reference, key }, ...rows].slice(0, 20)));
}

function storedOrders(): { reference: string; key: string }[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ORDER_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((row) => row?.reference && row?.key) : [];
  } catch { return []; }
}

function Unavailable() {
  return (
    <Box data-page-bleed="true" sx={{ bgcolor: "#f5f7fa", minHeight: "60vh" }}>
      <PageBanner overline="University shop" title="UoGGebeya" />
      <Box sx={{ maxWidth: CONTENT, mx: "auto", px: { xs: 2, sm: 4 }, py: 5 }}>
        <Alert severity="info">The university shop is not available on this site.</Alert>
      </Box>
    </Box>
  );
}

function itemCount(count: number) {
  return `${count} ${count === 1 ? "item" : "items"}`;
}

function ShopPage({ title, intro, banner, back, children }: { title: string; intro?: string; banner?: ReactNode; back?: { href: string; label: string }; children: ReactNode }) {
  const site = usePublicSiteBranding();
  if (!site.modules.gebeya) return <Unavailable />;
  return (
    <Box data-page-bleed="true" sx={{ bgcolor: "#f5f7fa", minHeight: "60vh" }}>
      {banner ?? (
        <PageBanner overline={site.displayName} title={title}>
          {back ? <Link href={back.href} style={{ color: "inherit", fontWeight: 700, textUnderlineOffset: 4 }}>← {back.label}</Link> : null}
          {intro ? <Box sx={{ mt: back ? 1 : 0 }}>{intro}</Box> : null}
        </PageBanner>
      )}
      <Box sx={{ maxWidth: CONTENT, mx: "auto", px: { xs: 2, sm: 4 }, py: { xs: 3, md: 5 } }}>{children}</Box>
    </Box>
  );
}

function ProductCard({ product, currency }: { product: Product; currency: string }) {
  return (
    <Box component="article" sx={{ ...cardSx, display: "flex", flexDirection: "column", transition: "box-shadow .2s ease, transform .2s ease", "&:hover, &:focus-within": { boxShadow: "0 12px 28px rgba(10,30,60,.12)", transform: "translateY(-2px)" } }}>
      <Box component={Link} href={`/gebeya/products/${product.slug}`} sx={{ textDecoration: "none", color: "inherit", display: "flex", flexDirection: "column", height: "100%" }}>
        <Box sx={{ height: 210, bgcolor: "grey.200", backgroundImage: product.preview_image_url ? `url(${product.preview_image_url})` : undefined, backgroundSize: "cover", backgroundPosition: "center" }} />
        <Box sx={{ p: 2.25, display: "grid", gap: .5, flex: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: "primary.main" }}>
            {catalogueLabel(product.kind_label, product.category.name)}
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: 18, lineHeight: 1.25 }}>{product.name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>{product.summary}</Typography>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mt: 1 }}>
            <Typography sx={{ fontWeight: 800 }}>{product.has_variants ? "From " : ""}{money(product.price, currency)}</Typography>
            <Typography variant="body2" color={product.in_stock ? "success.main" : "text.secondary"}>{product.in_stock ? "Available" : "Out of stock"}</Typography>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

function ProductGrid({ products, currency }: { products: Product[]; currency: string }) {
  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2, minmax(0,1fr))", md: "repeat(3, minmax(0,1fr))", lg: "repeat(4, minmax(0,1fr))" } }}>
      {products.map((product) => <ProductCard key={product.id} product={product} currency={currency} />)}
    </Box>
  );
}

export function PublicGebeyaHome() {
  const [home, setHome] = useState<{ settings: Settings; categories: Category[]; featured: Product[]; pay_methods?: PayMethod[] } | null>(null);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => { void gebeyaFetch<typeof home>("/").then((result) => { if (result.ok && result.body) setHome(result.body); else setMissing(true); setLoading(false); }); }, []);
  const currency = home?.settings.currency || "ETB";
  return (
    <ShopPage
      title={home?.settings.store_name || "University shop"}
      banner={<PublicGebeyaHero store={home?.settings.store_name || "University shop"} tagline={home?.settings.tagline || ""} currency={currency} products={home?.featured ?? []} />}
    >
      {missing ? <Alert severity="info">The university shop is not available on this site.</Alert> : null}
      {loading ? <Typography color="text.secondary" sx={{ mb: 3 }}>Loading the shop…</Typography> : null}
      <Box id="shop-catalogue" sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" }, mb: 5 }}>
        {[
          ["1", "Choose products", "Browse apparel, photographs, films and publications. Previews are public."],
          ["2", "Pay with UoGPay", home?.pay_methods?.length ? `Pay with ${home.pay_methods.map((method) => method.display_name).join(", ")}.` : "Place the order and follow the payment instructions."],
          ["3", "Collect or download", "Pickup orders are released after payment. Digital files appear on the order page."],
        ].map(([step, title, text]) => (
          <Box key={step} sx={{ ...cardSx, p: 2.5 }}>
            <Typography sx={{ fontWeight: 800, color: "primary.main" }}>Step {step}</Typography>
            <Typography sx={{ fontWeight: 800, fontSize: 20, mt: .5 }}>{title}</Typography>
            <Typography color="text.secondary" sx={{ mt: .75 }}>{text}</Typography>
          </Box>
        ))}
      </Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, alignItems: "end", flexWrap: "wrap", mb: 2.5 }}>
        <Box>
          <Typography sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "primary.dark" }}>Catalogue</Typography>
          <Typography component="h2" sx={{ fontSize: { xs: 26, md: 32 }, fontWeight: 800 }}>Shop by category</Typography>
        </Box>
        <Button component={Link} href="/gebeya/products" variant="contained" color="primary">Browse all products</Button>
      </Box>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(5, minmax(0, 1fr))" }, mb: 5 }}>
        {(home?.categories ?? []).map((category) => (
          <Box key={category.id} component={Link} href={`/gebeya/products?category=${category.slug}`} sx={{ ...cardSx, textDecoration: "none", color: "inherit", "&:hover": { borderColor: "primary.main" } }}>
            <Box sx={{ height: 112, bgcolor: "grey.200", backgroundImage: category.preview_image_url ? `url(${category.preview_image_url})` : undefined, backgroundSize: "cover", backgroundPosition: "center" }} />
            <Box sx={{ p: 2 }}>
              <Typography sx={{ fontWeight: 800 }}>{category.name}</Typography>
              <Typography variant="body2" color="text.secondary">{category.product_count ?? 0} {(category.product_count ?? 0) === 1 ? "product" : "products"}</Typography>
            </Box>
          </Box>
        ))}
      </Box>
      <Typography component="h2" sx={{ fontSize: { xs: 26, md: 32 }, fontWeight: 800, mb: 2.5 }}>Featured products</Typography>
      <ProductGrid products={home?.featured ?? []} currency={currency} />
      {home && home.featured.length === 0 ? <Alert severity="info">No products are published yet.</Alert> : null}
    </ShopPage>
  );
}

export function PublicGebeyaProducts({ category = "", q = "" }: { category?: string; q?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState(q);
  const [rows, setRows] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [currency, setCurrency] = useState("ETB");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setQuery(q); }, [q]);
  useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    setLoaded(false);
    void gebeyaFetch<{ results: Product[] }>(`/products/?${params}`).then((result) => { setRows(result.body?.results ?? []); setLoaded(true); });
    void gebeyaFetch<{ settings: Settings; categories: Category[] }>("/").then((result) => {
      if (result.body?.settings.currency) setCurrency(result.body.settings.currency);
      if (result.body?.categories) setCategories(result.body.categories);
    });
  }, [category, query]);
  const active = categories.find((row) => row.slug === category);
  return (
    <ShopPage title={active?.name || "Products"} intro={active?.description || "Browse university apparel, publications, images, videos and other campus products."}>
      <Stack component="form" direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mb: 3 }} alignItems={{ md: "center" }} onSubmit={(event) => { event.preventDefault(); router.push(query.trim() ? `/gebeya/products?q=${encodeURIComponent(query.trim())}` : "/gebeya/products"); }}>
        <TextField label="Search products" value={query} onChange={(event) => setQuery(event.target.value)} sx={{ maxWidth: 420, bgcolor: "background.paper" }} />
        <Button type="submit" variant="contained" color="primary">Search</Button>
      </Stack>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 3 }}>
        <Button component={Link} href="/gebeya/products" variant={category ? "outlined" : "contained"} color="primary">All</Button>
        {categories.map((row) => <Button key={row.id} component={Link} href={`/gebeya/products?category=${row.slug}`} variant={category === row.slug ? "contained" : "outlined"} color="primary">{row.name}</Button>)}
      </Stack>
      {!loaded ? <Typography color="text.secondary">Loading products…</Typography> : <ProductGrid products={rows} currency={currency} />}
      {loaded && rows.length === 0 ? <Alert severity="info">No matching products.</Alert> : null}
    </ShopPage>
  );
}

export function PublicGebeyaProduct({ slug }: { slug: string }) {
  const router = useRouter();
  const [product, setProduct] = useState<Product | null>(null);
  const [color, setColor] = useState("");
  const [size, setSize] = useState("");
  const [variant, setVariant] = useState("");
  const [image, setImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { void gebeyaFetch<Product>(`/products/${slug}/`).then((result) => { if (result.ok) setProduct(result.body); else setError("This product is not available."); }); }, [slug]);
  const variants = product?.variants ?? [];
  const colors = [...new Set(variants.map((item) => item.color).filter(Boolean))];
  const sizes = [...new Set(variants.filter((item) => !color || item.color === color).map((item) => item.size).filter(Boolean))];
  const chosen = variants.find((item) => item.id === variant)
    || variants.find((item) => (!colors.length || item.color === color) && (!sizes.length || item.size === size) && (color || size || !product?.has_variants));
  const price = chosen?.price || product?.price || "0";
  const available = chosen ? chosen.available : product?.available;
  const cap = stockCap(available);
  const images = product ? galleryFor(product, chosen) : [];
  const needsChoice = Boolean(product?.has_variants && !chosen);
  useEffect(() => { setQuantity((current) => Math.max(1, Math.min(Math.max(cap, 1), current))); setImage(0); }, [cap, chosen?.id]);
  function choose(nextColor: string, nextSize: string) {
    const nextSizes = [...new Set(variants.filter((item) => !nextColor || item.color === nextColor).map((item) => item.size).filter(Boolean))];
    const keptSize = nextSizes.includes(nextSize) ? nextSize : "";
    setColor(nextColor);
    setSize(keptSize);
    const match = variants.find((item) => (!colors.length || item.color === nextColor) && (!nextSizes.length || item.size === keptSize));
    const ready = (!colors.length || Boolean(nextColor)) && (!nextSizes.length || Boolean(keptSize));
    setVariant(match && ready ? match.id : "");
    setNotice("");
  }
  return (
    <ShopPage title={product?.name || "Product"} intro={product ? catalogueLabel(product.kind_label, product.category.name) : undefined} back={{ href: "/gebeya/products", label: "All products" }}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {product ? (
        <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "minmax(0,1.2fr) minmax(320px,.8fr)" }, alignItems: "start" }}>
          <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: images.length > 1 ? "76px minmax(0,1fr)" : "1fr" } }}>
            {images.length > 1 ? (
              <Stack direction={{ xs: "row", sm: "column" }} spacing={1} sx={{ overflowX: "auto" }}>
                {images.map((src, index) => (
                  <Box key={src} component="button" type="button" aria-label={`Show preview ${index + 1}`} aria-pressed={index === image} onClick={() => setImage(index)}
                    sx={{ width: 76, height: 76, p: 0, borderRadius: 2, border: 2, borderColor: index === image ? "primary.main" : "divider", bgcolor: "grey.100", cursor: "pointer", backgroundImage: `url(${src})`, backgroundSize: "cover", backgroundPosition: "center", flex: "0 0 auto" }} />
                ))}
              </Stack>
            ) : null}
            <Box sx={{ ...cardSx, p: 1.5 }}>
              {product.preview_video_url ? <Box component="video" src={product.preview_video_url} controls sx={{ width: "100%", borderRadius: 2, bgcolor: "black", maxHeight: 420, mb: 1.5 }} /> : null}
              {images[image] ? <Box component="img" src={images[image]} alt={product.name} sx={{ width: "100%", borderRadius: 2, minHeight: { md: 460 }, maxHeight: 620, objectFit: "cover", bgcolor: "grey.100" }} /> : null}
            </Box>
          </Box>
          <Box sx={{ ...cardSx, p: { xs: 2, md: 3 }, position: { md: "sticky" }, top: { md: 16 } }}>
            <Stack spacing={2}>
              <Typography color="text.secondary">{catalogueLabel(product.kind_label, product.category.name)}</Typography>
              <Typography component="p" variant="h4" sx={{ fontWeight: 800 }}>{money(price)}</Typography>
              <Typography>{product.summary}</Typography>
              {product.description && product.description !== product.summary ? <Typography sx={{ whiteSpace: "pre-wrap" }} color="text.secondary">{product.description}</Typography> : null}
              <Typography variant="body2" color={!product.in_stock || (chosen && chosen.available === 0) ? "error.main" : "success.main"}>
                {!product.in_stock || chosen?.available === 0 ? "Out of stock" : available == null ? "In stock" : available <= 5 ? `Only ${available} left` : `${available} available`}
              </Typography>
              {colors.length ? (
                <Box>
                  <Typography sx={{ fontWeight: 800, mb: 1 }}>Colour: {color || "Choose a colour"}</Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {colors.map((name) => {
                      const stock = variants.filter((item) => item.color === name).reduce((sum, item) => sum + (item.available ?? 1), 0);
                      const selected = color === name;
                      return (
                        <Button key={name} variant={selected ? "contained" : "outlined"} color="primary" disabled={stock === 0} onClick={() => choose(name, sizes.includes(size) ? size : "")}
                          startIcon={<Box component="span" sx={{ width: 16, height: 16, borderRadius: "50%", bgcolor: COLOR_SWATCH[name.toLowerCase()] || "#8aa0b8", border: "1px solid rgba(0,0,0,.2)" }} />}>
                          {name}{stock === 0 ? " · sold out" : ""}
                        </Button>
                      );
                    })}
                  </Stack>
                </Box>
              ) : null}
              {sizes.length ? (
                <Box>
                  <Typography sx={{ fontWeight: 800, mb: 1 }}>Size: {size || "Choose a size"}</Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {sizes.map((name) => {
                      const match = variants.find((item) => item.size === name && (!color || item.color === color));
                      const soldOut = !match || match.available === 0;
                      return <Button key={name} variant={size === name ? "contained" : "outlined"} color="primary" disabled={!color && colors.length > 0 || soldOut} onClick={() => choose(color, name)}>{name}</Button>;
                    })}
                  </Stack>
                </Box>
              ) : null}
              {product.has_variants && !colors.length && !sizes.length ? (
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {variants.map((item) => <Button key={item.id} variant={variant === item.id ? "contained" : "outlined"} color="primary" disabled={item.available === 0} onClick={() => { setVariant(item.id); setNotice(""); }}>{item.name}{item.available === 0 ? " · sold out" : ""}</Button>)}
                </Stack>
              ) : null}
              <Stack direction="row" spacing={1} alignItems="center">
                <Button variant="outlined" aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => setQuantity((current) => Math.max(1, current - 1))}>−</Button>
                <TextField label="Quantity" type="number" value={quantity} inputProps={{ min: 1, max: Math.max(cap, 1) }} onChange={(event) => setQuantity(Math.max(1, Math.min(Math.max(cap, 1), Number(event.target.value) || 1)))} sx={{ width: 110 }} />
                <Button variant="outlined" aria-label="Increase quantity" disabled={quantity >= cap || cap < 1} onClick={() => setQuantity((current) => Math.min(cap, current + 1))}>+</Button>
              </Stack>
              {cap > 0 && cap < MAX_LINE ? <Typography variant="body2" color="text.secondary">You can order up to {cap} of this option.</Typography> : null}
              {needsChoice ? <Typography variant="body2" color="text.secondary">{colors.length && !color ? "Choose a colour" : "Choose a size"} to add this product.</Typography> : null}
              {notice ? <Alert severity="info">{notice}</Alert> : null}
              <Button variant="contained" color="primary" size="large" disabled={!product.in_stock || needsChoice || cap < 1} onClick={() => {
                const lines = readCart();
                const existing = lines.find((line) => line.slug === product.slug && line.variant === (chosen?.id || undefined));
                const nextQuantity = Math.min(cap, (existing?.quantity ?? 0) + quantity);
                if (existing && existing.quantity >= cap) { setNotice(`The cart already has the ${cap} available.`); return; }
                if (existing) existing.quantity = nextQuantity;
                else lines.push({ slug: product.slug, name: product.name, variant: chosen?.id, variantName: chosen?.name, color: chosen?.color, size: chosen?.size, price, quantity: nextQuantity, image: chosen?.image_url || product.preview_image_url, kind: product.kind, available });
                writeCart(lines);
                router.push("/gebeya/cart");
              }}>Add to cart</Button>
              <Typography variant="body2" color="text.secondary">Preview is public. Full image, video or publication files are released after the order is paid.</Typography>
            </Stack>
          </Box>
        </Box>
      ) : null}
    </ShopPage>
  );
}

function CheckoutSteps({ step }: { step: number }) {
  return <Box component="ol" aria-label="Shopping progress" sx={{ display: "flex", p: 0, mb: 3, gap: 1, listStyle: "none" }}>
    {["Cart", "Checkout", "Order"].map((label, i) => (
      <Box component="li" key={label} aria-current={i === step ? "step" : undefined}
        sx={{ flex: 1, borderTop: 4, borderColor: i <= step ? "primary.main" : "divider", pt: 1, fontWeight: i === step ? 800 : 500, fontSize: 14 }}>
        {i < step ? "\u2713" : i + 1} {label}
      </Box>
    ))}
  </Box>;
}

export function PublicGebeyaCart() {
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState<CartLine | null>(null);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void refreshCart(readCart()).then((result) => { setLines(result.lines); setNotes(result.notes); writeCart(result.lines); setReady(true); }).catch(() => setFailed(true));
  }, []);
  const total = useMemo(() => lines.reduce((sum, line) => sum + Number(line.price) * line.quantity, 0), [lines]);
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  function update(next: CartLine[]) { setLines(next); writeCart(next); }
  return (
    <ShopPage title="Cart" intro="Review quantities before checkout. Each option can be increased only up to the stock still available." back={{ href: "/gebeya/products", label: "Continue shopping" }}>
      <CheckoutSteps step={0} />
      {failed && <Alert severity="error" action={<Button onClick={() => window.location.reload()}>Retry</Button>}>Could not check stock. Your cart is saved.</Alert>}
      {removed && <Alert severity="info" sx={{ mb: 2 }} action={<Button onClick={() => { update([...lines, removed]); setRemoved(null); }}>Undo</Button>}>{removed.name} removed</Alert>}
      {ready && lines.length === 0 ? <Alert severity="info">Your cart is empty. <Link href="/gebeya/products">Browse products</Link></Alert> : null}
      {!ready && !failed ? <Typography color="text.secondary">Checking availability…</Typography> : null}
      {notes.map((note) => <Alert key={note} severity="warning" sx={{ mb: 1.5 }}>{note}</Alert>)}
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "minmax(0,1.45fr) minmax(280px,.55fr)" }, alignItems: "start" }}>
        <Box sx={{ ...cardSx }}>
          {lines.length ? (
            <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: "divider", display: "flex", justifyContent: "space-between", gap: 2 }}>
              <Typography sx={{ fontWeight: 800 }}>{lines.length} {lines.length === 1 ? "product" : "products"}</Typography>
              <Typography color="text.secondary">{itemCount(units)}</Typography>
            </Box>
          ) : null}
          {lines.map((line, index) => {
            const cap = stockCap(line.available);
            const option = optionText(line);
            return (
              <Box key={`${line.slug}-${line.variant ?? ""}`} sx={{ p: 2.5, display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "104px minmax(0,1fr) auto" }, alignItems: "center", borderBottom: index === lines.length - 1 ? 0 : 1, borderColor: "divider" }}>
                <Box component={Link} aria-label={line.name} href={`/gebeya/products/${line.slug}`} sx={{ width: { xs: 84, sm: 104 }, height: { xs: 84, sm: 104 }, borderRadius: 2, bgcolor: "grey.200", backgroundImage: line.image ? `url(${line.image})` : undefined, backgroundSize: "cover", backgroundPosition: "center" }} />
                <Box>
                  <Typography component={Link} href={`/gebeya/products/${line.slug}`} sx={{ fontWeight: 800, color: "inherit", textDecoration: "none" }}>{line.name}</Typography>
                  {option ? <Typography variant="body2" color="text.secondary">{option}</Typography> : null}
                  <Typography variant="body2" color="text.secondary">{money(line.price)} each</Typography>
                  <Typography variant="body2" color={cap <= 5 ? "warning.main" : "success.main"}>{line.available == null ? "In stock" : `${line.available} available`}</Typography>
                  <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1} alignItems="center" sx={{ mt: 1 }}>
                    <Button size="small" variant="outlined" aria-label={`Decrease ${line.name}`} sx={{ minWidth: 44, minHeight: 44 }} disabled={line.quantity <= 1} onClick={() => update(lines.map((row, rowIndex) => rowIndex === index ? { ...row, quantity: Math.max(1, row.quantity - 1) } : row))}>−</Button>
                    <Typography role="status" aria-label={`Quantity for ${line.name}`} sx={{ minWidth: 24, textAlign: "center", fontWeight: 800 }}>{line.quantity}</Typography>
                    <Button size="small" variant="outlined" aria-label={`Increase ${line.name}`} sx={{ minWidth: 44, minHeight: 44 }} disabled={line.quantity >= cap} onClick={() => update(lines.map((row, rowIndex) => rowIndex === index ? { ...row, quantity: Math.min(cap, row.quantity + 1) } : row))}>+</Button>
                    <Button aria-label={`Remove ${line.name}`} onClick={() => { setRemoved(line); update(lines.filter((_, row) => row !== index)); }}>Remove</Button>
                  </Stack>
                  {line.quantity >= cap && line.available != null ? <Typography variant="caption" color="text.secondary">Maximum available quantity reached.</Typography> : null}
                </Box>
                <Typography sx={{ fontWeight: 800, textAlign: { sm: "right" } }}>{money((Number(line.price) * line.quantity).toFixed(2))}</Typography>
              </Box>
            );
          })}
        </Box>
        {lines.length ? (
          <Box sx={{ ...cardSx, p: 2.5, position: { md: "sticky" }, top: { md: 16 } }}>
            <Typography sx={{ fontWeight: 800, fontSize: 20 }}>Order summary</Typography>
            <Stack spacing={1} sx={{ mt: 1.5 }}>
              {lines.map((line) => (
                <Box key={`${line.slug}-${line.variant ?? ""}-sum`} sx={{ display: "flex", justifyContent: "space-between", gap: 2 }}>
                  <Typography variant="body2">{line.name}{optionText(line) ? ` · ${optionText(line)}` : ""} × {line.quantity}</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{money((Number(line.price) * line.quantity).toFixed(2))}</Typography>
                </Box>
              ))}
            </Stack>
            <Typography aria-live="polite" sx={{ fontWeight: 800, fontSize: 24, my: 2 }}>{money(total.toFixed(2))}</Typography>
            <Button component={Link} href="/gebeya/checkout" variant="contained" color="primary" fullWidth size="large">Checkout</Button>
            <Button component={Link} href="/gebeya/products" fullWidth sx={{ mt: 1 }}>Continue shopping</Button>
          </Box>
        ) : null}
      </Box>
    </ShopPage>
  );
}

export function PublicGebeyaCheckout() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [methods, setMethods] = useState<PayMethod[]>([]);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [form, setForm] = useState({ customer_name: "", customer_email: "", customer_phone: "", audience: "STUDENT", fulfillment: "PICKUP", method: "", note: "" });
  const sending = useRef(false);
  const checkoutError = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error && !busy) checkoutError.current?.focus();
  }, [error, busy]);
  const [opening, setOpening] = useState(false);
  const selectedMethod = methods.find(method => method.id === form.method);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(false);
  const retryKey = "uoggebeya.pending";
  const digitalOnly = lines.length > 0 && lines.every(line => ["IMAGE", "VIDEO", "PUBLICATION"].includes(line.kind || ""));
  const fulfillment = methods.length
    ? digitalOnly ? "DIGITAL" : settings?.pickup_enabled ? "PICKUP" : ""
    : form.fulfillment === "TRANSFER" && settings?.transfer_enabled ? "TRANSFER"
      : settings?.pickup_enabled ? "PICKUP" : settings?.transfer_enabled ? "TRANSFER" : "";
  useEffect(() => {
    let active = true;
    if (sessionStorage.getItem(retryKey)) { setRetry(true); return; }
    void Promise.all([refreshCart(readCart()), gebeyaFetch<{ settings: Settings; pay_methods?: PayMethod[] }>("/")])
      .then(([cart, result]) => {
        if (!active) return;
        if (!result.ok || !result.body) throw new Error("Shop unavailable");
        const options = result.body.pay_methods ?? [];
        setSettings(result.body.settings);
        setMethods(options);
        setForm(current => ({ ...current, method: options[0]?.id || "" }));
        setLines(cart.lines);
        writeCart(cart.lines);
        setReady(true);
        setError(cart.notes.join(" "));
      }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  const total = lines.reduce((sum, line) => sum + Number(line.price) * line.quantity, 0);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      let token = sessionStorage.getItem(retryKey);
      let body = "{}";
      if (!token) {
        if (!form.customer_email.trim() && !form.customer_phone.trim()) {
          setError("Enter an email address or a phone number.");
          return;
        }
        const checked = await refreshCart(readCart());
        setLines(checked.lines);
        writeCart(checked.lines);
        if (checked.notes.length || JSON.stringify(lines) !== JSON.stringify(checked.lines)) {
          setError(checked.notes.join(" ") || "Your cart changed. Review your order and try again.");
          return;
        }
        if (!lines.length || !fulfillment) return;
        const items = lines.map(({ slug, variant, quantity, price }) => ({ slug, variant, quantity, price }));
        body = JSON.stringify({ ...form, fulfillment, items });
        token = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, "0")).join("");
        sessionStorage.setItem(retryKey, token);
      }
      const result = await gebeyaFetch<Order & { access_key: string }>("/checkout/", {
        method: "POST", headers: { "X-Gebeya-Attempt": token }, body,
      });
      if (!result.ok || !result.body?.access_key) {
        if (result.status === 400 || result.status === 404) {
          sessionStorage.removeItem(retryKey);
          if (retry) { window.location.reload(); return; }
          const details = (result.body as { error?: { details?: Record<string, string[]> } } | null)?.error?.details;
          setError(details ? Object.values(details).flat()[0] || "Review your order." : "Review your contact details and cart.");
        } else {
          setRetry(true);
        }
        return;
      }
      remember(result.body.reference, result.body.access_key);
      writeCart([]);
      sessionStorage.removeItem(retryKey);
      if (result.body.payment?.status === "PENDING" && result.body.payment?.merchant_reference && result.body.payment_access_key) {
        const { merchant_reference: reference, flow } = result.body.payment;
        const key = result.body.payment_access_key;
        rememberPayment({
          reference, key, service: `Shop order ${result.body.reference}`,
          amount: result.body.total, currency: result.body.currency, created: new Date().toISOString(),
        });
        // Recovery checks must never restart a previously submitted payment.
        if (!retry && (flow ?? selectedMethod?.flow) === "ONLINE") {
          setOpening(true);
          if (await openPaymentGateway(reference, key)) return;
        }
        window.location.assign(`/uogpay/payments/${encodeURIComponent(reference)}#k=${encodeURIComponent(key)}`);
        return;
      }
      window.location.assign(`/gebeya/orders/${result.body.reference}`);
    } catch {
      if (sessionStorage.getItem(retryKey)) setRetry(true);
      else setError("We could not check availability. Your cart is saved. Try again.");
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }
  if (retry || failed) return <ShopPage title="Checkout">
    <Alert severity="warning" action={<Button disabled={busy} onClick={() => retry ? void submit() : window.location.reload()}>
      {retry ? "Check order" : "Retry"}
    </Button>}>{retry ? "We could not confirm your last order. Check its status before placing another." : "Unable to load the shop. Your cart is saved."}</Alert>
  </ShopPage>;
  return (
    <ShopPage title="Checkout" intro="Enter your details, choose collection and pay with UoGPay." back={{ href: "/gebeya/cart", label: "Back to cart" }}>
      {error ? <Alert ref={checkoutError} tabIndex={-1} severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
      <CheckoutSteps step={1} />
      {!ready && <Typography role="status">Checking prices and delivery options...</Typography>}
      {ready && !fulfillment && <Alert severity="warning">No suitable delivery method is available. Contact the shop or adjust your cart.</Alert>}
      {ready && lines.length === 0 ? <Alert severity="info" sx={{ mb: 2 }}>Your cart is empty. <Link href="/gebeya/products">Browse products</Link></Alert> : null}
      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "minmax(0,1.15fr) minmax(280px,.85fr)" }, alignItems: "start" }}>
        <Box component="form" onSubmit={(event) => void submit(event)} sx={{ ...cardSx, p: { xs: 2, md: 3 } }}>
          <Stack spacing={2}>
            <Typography component="h2" variant="h6">Contact details</Typography>
            <TextField autoComplete="name" label="Full name" required value={form.customer_name} onChange={(event) => setForm({ ...form, customer_name: event.target.value })} />
            <TextField label="Email" autoComplete="email" type="email" value={form.customer_email} onChange={(event) => setForm({ ...form, customer_email: event.target.value })} helperText="Enter an email or a phone number." />
            <TextField label="Phone" type="tel" autoComplete="tel" value={form.customer_phone} onChange={(event) => setForm({ ...form, customer_phone: event.target.value })} />
            <TextField select label="I am a" value={form.audience} onChange={(event) => setForm({ ...form, audience: event.target.value })}>
              {[["STUDENT", "Student"], ["STAFF", "Staff"], ["COMMUNITY", "Community"], ["OTHER", "Other"]].map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
            </TextField>
            {methods.length ? (
              <>
                <Typography component="h2" variant="h6">Delivery</Typography>
                {fulfillment && <Alert severity="info">{digitalOnly ? "Digital files will be available in My orders after payment." : settings?.pickup_instructions || "Collect your items on campus. Digital files will appear in My orders."}</Alert>}
                <Box>
                  <Typography sx={{ fontWeight: 800, mb: 1 }}>Pay with UoGPay</Typography>
                  <Box role="radiogroup" aria-label="Pay with UoGPay" sx={{ display: "grid", gap: 1.25 }}>
                    {methods.map((method) => {
                      const selected = method.id === form.method;
                      return (
                        <Box key={method.id} component="label" sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", p: 1.75, borderRadius: 2, cursor: "pointer", border: 2, borderColor: selected ? "primary.main" : "divider", bgcolor: selected ? "rgba(0,60,120,.04)" : "background.paper" }}>
                          <input type="radio" name="gebeya-method" value={method.id} checked={selected} onChange={() => setForm({ ...form, method: method.id })} style={{ marginTop: 4 }} />
                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontWeight: 800 }}>{method.display_name}</Typography>
                            <Typography variant="body2" color="text.secondary">{method.description || (method.flow === "ONLINE" ? "Pay on the provider page. The shop confirms the order only after UoGPay checks the payment." : "Follow the account instructions, then wait for the university to confirm the transfer.")}</Typography>
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              </>
            ) : (
              <>
                <TextField select label="Payment and collection" value={fulfillment} onChange={(event) => setForm({ ...form, fulfillment: event.target.value })}>
                  {settings?.pickup_enabled !== false ? <MenuItem value="PICKUP">Campus pickup</MenuItem> : null}
                  {settings?.transfer_enabled !== false ? <MenuItem value="TRANSFER">Bank transfer</MenuItem> : null}
                </TextField>
                {fulfillment === "PICKUP" ? <Alert severity="info">{settings?.pickup_instructions}</Alert> : (
                  <Alert severity="info">{settings?.transfer_instructions} {settings?.transfer_account_name} {settings?.transfer_account_number}</Alert>
                )}
              </>
            )}
            {selectedMethod?.is_test && <Alert severity="warning">Test payment. No money will move and no goods will be released.</Alert>}
            <TextField label="Note" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
            <Button type="submit" variant="contained" color="primary" size="large" disabled={!ready || !lines.length || !fulfillment || busy || opening}>
              {opening ? `Opening ${selectedMethod?.display_name}...` : busy ? "Placing order..." :
                selectedMethod?.flow === "ONLINE" ? `Place order and pay with ${selectedMethod.display_name}` :
                selectedMethod ? "Place order and view transfer instructions" : "Place order"}
            </Button>
          </Stack>
        </Box>
        <Box sx={{ ...cardSx, p: 2.5 }}>
          <Typography sx={{ fontWeight: 800, fontSize: 20, mb: 1.5 }}>Your order</Typography>
          <Stack spacing={1.25}>
            {lines.map((line) => (
              <Box key={`${line.slug}-${line.variant ?? ""}`} sx={{ display: "flex", justifyContent: "space-between", gap: 2 }}>
                <Typography>{line.name}{optionText(line) ? ` · ${optionText(line)}` : ""} × {line.quantity}</Typography>
                <Typography sx={{ fontWeight: 700 }}>{money((Number(line.price) * line.quantity).toFixed(2))}</Typography>
              </Box>
            ))}
          </Stack>
          <Box sx={{ display: "flex", justifyContent: "space-between", mt: 2, pt: 2, borderTop: 1, borderColor: "divider" }}>
            <Typography sx={{ fontWeight: 800 }}>Total</Typography>
            <Typography sx={{ fontWeight: 800 }}>{money(total.toFixed(2), settings?.currency || "ETB")}</Typography>
          </Box>
        </Box>
      </Box>
    </ShopPage>
  );
}

export function PublicGebeyaOrders() {
  const [rows, setRows] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    void Promise.all(storedOrders().map(async (row) => {
      const result = await gebeyaFetch<Order>(`/orders/${row.reference}/`, {}, row.key);
      return result.ok ? result.body : null;
    })).then((items) => { setRows(items.filter((item): item is Order => Boolean(item))); setLoaded(true); });
  }, []);
  return (
    <ShopPage title="My orders" intro="Orders placed on this device." back={{ href: "/gebeya", label: "Back to shop" }}>
      {loaded && rows.length === 0 ? <Alert severity="info">No orders are saved on this device.</Alert> : null}
      <Stack spacing={1.5}>
        {rows.map((order) => (
          <Box key={order.reference} component={Link} href={`/gebeya/orders/${order.reference}`} sx={{ ...cardSx, p: 2.5, textDecoration: "none", color: "inherit", display: "flex", justifyContent: "space-between", gap: 2, flexWrap: "wrap" }}>
            <Box>
              <Typography sx={{ fontWeight: 800 }}>{order.reference}</Typography>
              <Typography color="text.secondary">{order.status_label} · {FULFILLMENT[order.fulfillment] || order.fulfillment}</Typography>
            </Box>
            <Typography sx={{ fontWeight: 800 }}>{money(order.total, order.currency)}</Typography>
          </Box>
        ))}
      </Stack>
    </ShopPage>
  );
}

export function PublicGebeyaOrder({ reference }: { reference: string }) {
  const [opening, setOpening] = useState(false);
  async function resumePayment(payment: NonNullable<Order["payment"]>) {
    const ref = payment.merchant_reference;
    const key = storedPayKey(ref);
    if (!key || opening) return;
    setOpening(true);
    if (payment.flow === "ONLINE" && await openPaymentGateway(ref, key)) return;
    window.location.assign(`/uogpay/payments/${encodeURIComponent(ref)}#k=${encodeURIComponent(key)}`);
  }
  const [order, setOrder] = useState<Order | null>(null);
  const [referenceText, setReferenceText] = useState("");
  const [error, setError] = useState("");
  async function load() {
    const saved = storedOrders().find((row) => row.reference === reference)?.key;
    if (!saved) { setError("This order is not saved on this device."); return; }
    const result = await gebeyaFetch<Order>(`/orders/${reference}/`, {}, saved);
    if (result.ok) setOrder(result.body); else setError("Order not found.");
  }
  useEffect(() => { void load(); }, [reference]);
  async function act(path: string, body: object = {}) {
    const saved = storedOrders().find((row) => row.reference === reference)?.key;
    const result = await gebeyaFetch<Order>(path, { method: "POST", body: JSON.stringify(body) }, saved);
    if (!result.ok) setError("That action could not be completed.");
    else { setOrder(result.body); setError(""); }
  }
  const paid = order ? ["PAID", "READY", "FULFILLED"].includes(order.status) : false;
  return (
    <ShopPage title={order ? `Order ${order.reference}` : "Order"} intro={order ? order.status_label : undefined} back={{ href: "/gebeya/orders", label: "My orders" }}>
      <CheckoutSteps step={2} />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {order && <Stack spacing={1} sx={{ mb: 2 }}>
        <Alert severity={order.status === "REVIEW" ? "warning" : paid && !order.payment?.is_test ? "success" : "info"}
          action={<Button onClick={() => void load()}>Refresh</Button>}>
          {order.payment?.is_test ? "Test order. No payment or delivery will occur." :
           order.status === "REVIEW" ? "Your payment is under review. Keep your reference and do not pay again." :
           !order.payment && order.status === "PENDING" ? "Your reservation expires after 24 hours. Complete payment to keep your items." :
           order.status_label}
        </Alert>
      </Stack>}
      {order ? (
        <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "minmax(0,1.3fr) minmax(260px,.7fr)" }, alignItems: "start" }}>
          <Box sx={{ ...cardSx, p: 2.5 }}>
            <Stack spacing={1.5}>
              {order.items.map((item) => (
                <Box key={item.product_name + item.variant_name} sx={{ display: "flex", justifyContent: "space-between", gap: 2, borderBottom: 1, borderColor: "divider", pb: 1.25 }}>
                  <Typography>{item.product_name}{item.variant_name ? ` · ${item.variant_name}` : ""} × {item.quantity}</Typography>
                  <Box sx={{ textAlign: "right" }}>
                    <Typography sx={{ fontWeight: 700 }}>{money(item.line_total, order.currency)}</Typography>
                    {item.download_url ? <Button href={item.download_url} target="_blank" rel="noreferrer">Download</Button> : null}
                  </Box>
                </Box>
              ))}
            </Stack>
          </Box>
          <Box sx={{ ...cardSx, p: 2.5 }}>
            <Stack spacing={1.25}>
              <Typography sx={{ fontWeight: 800, fontSize: 22 }}>{money(order.total, order.currency)}</Typography>
              <Typography>{FULFILLMENT[order.fulfillment] || order.fulfillment}</Typography>
              {order.payment ? <Typography>UoGPay {order.payment.merchant_reference} · {order.payment.status} · {order.payment.method}{order.payment.is_test ? " · test" : ""}</Typography> : null}
              {order.payment && order.status === "PENDING" && storedPayKey(order.payment.merchant_reference) ? (
                <Button variant="contained" disabled={opening} onClick={() => order.payment && void resumePayment(order.payment)}>
                  {opening ? "Opening..." : order.payment.flow === "ONLINE" ? `Resume with ${order.payment.method}` : "View transfer instructions"}
                </Button>
              ) : null}
              {order.payment?.receipt_number ? <Typography>Receipt {order.payment.receipt_number}</Typography> : null}
              {paid && order.pickup_code && order.fulfillment === "PICKUP" ? <Typography>Pickup code: {order.pickup_code}</Typography> : null}
              {order.can_submit_reference ? (
                <Stack spacing={1}>
                  <TextField label="Bank reference" value={referenceText} onChange={(event) => setReferenceText(event.target.value)} />
                  <Button variant="contained" color="primary" onClick={() => void act(`/orders/${reference}/reference/`, { submitted_reference: referenceText })}>Submit reference</Button>
                </Stack>
              ) : null}
              {order.can_cancel ? <Button color="error" onClick={() => { if (window.confirm("Cancel this order and release reserved stock?")) void act(`/orders/${reference}/cancel/`); }}>Cancel order</Button> : null}
            </Stack>
          </Box>
        </Box>
      ) : null}
    </ShopPage>
  );
}
