"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Check, ChevronDown, GraduationCap, ShieldCheck, Sparkles, UserPlus } from "lucide-react";
import { cn } from "@/common/lib/utils";
import { landingModules } from "@/content/landingModules";
import {
  formatNpr,
  pricingModules,
  salesWhatsAppHref,
  staffLoginPrice,
  type PricingModule,
} from "@/content/pricing";

// Staff login is a paid extra, so it is left out of the "included" list.
const isStaffLogin = (item: string) => item.toLowerCase().startsWith("staff login");

const CUSTOM = -1;
const fmtCount = (n: number) => n.toLocaleString("en-IN");

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

function sizeLabel(module: PricingModule, upTo: number) {
  return `Up to ${fmtCount(upTo)} ${module.unit}`;
}

const FAQS: { q: string; a: string }[] = [
  {
    q: "What does farm size mean?",
    a: "It is the number of birds on your farm. For a hatchery, it is the number of parent birds. Pick the size that fits your farm.",
  },
  {
    q: "Why is the price lower from year 2?",
    a: "You pay the full price in the first year. From year 2, you pay a lower renewal price each year to keep using Poultry360.",
  },
  {
    q: "Is VAT included?",
    a: "Yes. Every price on this page already includes 13% VAT. There is nothing extra to add.",
  },
  {
    q: "What is staff login?",
    a: `It lets your staff use Poultry360 with their own accounts. You can add as many staff as you want for ${formatNpr(staffLoginPrice)} a year, in any module.`,
  },
  {
    q: "Are training and data backup included?",
    a: "Yes. We train you and your team, and we keep a backup of your data. Both are part of the price.",
  },
  {
    q: "My farm is bigger than the sizes here. What do I do?",
    a: "Send us a message on WhatsApp. Our sales team will give you a price for your farm.",
  },
];

export default function PricingPlans() {
  const [moduleId, setModuleId] = useState(pricingModules[0].id);
  const [tierIndex, setTierIndex] = useState(0);
  const [withStaff, setWithStaff] = useState(false);

  const mod = pricingModules.find((m) => m.id === moduleId) ?? pricingModules[0];
  const isFlat = !mod.unit;
  const tier = tierIndex === CUSTOM ? null : mod.tiers[tierIndex] ?? mod.tiers[0];
  const features = landingModules.find((m) => m.id === mod.id)?.groups ?? [];

  const staff = withStaff ? staffLoginPrice : 0;
  const planName = isFlat ? mod.label : tier ? `${mod.label}, ${sizeLabel(mod, tier.upTo).toLowerCase()}` : `${mod.label}, ${mod.moreThanLabel?.toLowerCase()}`;
  const whatsAppMessage = tier
    ? `Hello, I want Poultry360 ${planName}${withStaff ? " with staff login" : ""}. First year ${formatNpr(tier.first + staff)}.`
    : `Hello, I want a price for Poultry360 ${planName}${withStaff ? " with staff login" : ""}.`;

  const pickModule = (id: string) => {
    setModuleId(id);
    setTierIndex(0);
  };

  return (
    <>
      {/* ── Hero ── */}
      <section className="relative overflow-hidden bg-[#0b3d12] pb-36 pt-14 text-white sm:pt-20 lg:pb-40">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />
        <div aria-hidden="true" className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-[#10841E] opacity-50 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-lime-400 opacity-15 blur-3xl" />

        <div className="relative mx-auto max-w-3xl px-4 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-lime-200 backdrop-blur sm:text-sm">
            <Sparkles className="h-3.5 w-3.5" />
            Pricing
          </span>
          <h1 className="mt-5 text-[2rem] font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.5rem]">
            Pay for your farm size.
            <br />
            <span className="text-lime-300">Get every feature.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-green-50/80 sm:text-lg">
            One yearly price. The first year, then a much lower price each year after. No hidden costs.
          </p>
          <ul className="mt-8 flex flex-wrap items-center justify-center gap-2 text-sm">
            {[
              { icon: BadgeCheck, text: "13% VAT included" },
              { icon: GraduationCap, text: "Training included" },
              { icon: ShieldCheck, text: "Data backup included" },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-green-50 ring-1 ring-white/10">
                <Icon className="h-4 w-4 text-lime-300" />
                {text}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Module picker, lifted over the hero ── */}
      <section className="relative z-10 -mt-24 px-4 lg:-mt-28">
        <div className="mx-auto max-w-5xl rounded-3xl border border-gray-200 bg-white p-2 shadow-[0_24px_60px_-20px_rgba(11,61,18,0.35)] sm:p-3">
          <p className="px-3 pb-2 pt-2 text-xs font-semibold uppercase tracking-[0.16em] text-gray-400 sm:pt-1">
            1. Choose your business
          </p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {pricingModules.map((m) => {
              const active = m.id === mod.id;
              const from = Math.min(...m.tiers.map((t) => t.first));
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickModule(m.id)}
                  className={cn(
                    "group flex items-center gap-3 rounded-2xl border p-3 text-left transition-all sm:p-4",
                    active
                      ? "border-primary bg-primary/[0.06] ring-1 ring-primary"
                      : "border-gray-200 hover:border-gray-300 hover:bg-gray-50",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors sm:h-11 sm:w-11",
                      active ? "bg-primary text-white" : "bg-gray-100 text-gray-600 group-hover:bg-white",
                    )}
                  >
                    <m.icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-gray-900 sm:text-base">{m.label}</span>
                    <span className="block text-xs text-gray-500">
                      {m.unit ? "from " : ""}
                      <span className="font-semibold text-gray-700">{formatNpr(from)}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Calculator ── */}
      <section id="price-calculator" className="scroll-mt-24 px-4 pb-16 pt-10 lg:pb-24 lg:pt-14">
        <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_380px] lg:items-start lg:gap-8">
          <div className="space-y-6">
            <div className="rounded-3xl border border-gray-200 bg-white p-5 sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gray-400">2. {isFlat ? "Your plan" : "How big is your farm?"}</p>
              {isFlat ? (
                <div className="mt-4 flex items-start gap-4 rounded-2xl bg-gray-50 p-5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <mod.icon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="font-semibold text-gray-900">One price for your shop</p>
                    <p className="mt-1 text-sm leading-relaxed text-gray-600">
                      Feed Dealer has one plan. Every feature is included, no matter how much you sell.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mt-1 text-sm text-gray-500">
                    Number of {mod.unit} you keep.
                  </p>
                  <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {mod.tiers.map((t, i) => {
                      const active = tierIndex === i;
                      return (
                        <button
                          key={t.upTo}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setTierIndex(i)}
                          className={cn(
                            "rounded-2xl border px-2 py-3 text-center transition-all",
                            active
                              ? "border-primary bg-primary text-white shadow-md shadow-primary/25"
                              : "border-gray-200 bg-white text-gray-900 hover:border-primary/40 hover:bg-primary/[0.03]",
                          )}
                        >
                          <span className={cn("block text-[11px] font-medium", active ? "text-green-100" : "text-gray-400")}>up to</span>
                          <span className="block text-base font-bold tabular-nums sm:text-lg">{fmtCount(t.upTo)}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      aria-pressed={tierIndex === CUSTOM}
                      onClick={() => setTierIndex(CUSTOM)}
                      className={cn(
                        "rounded-2xl border border-dashed px-2 py-3 text-center transition-all",
                        tierIndex === CUSTOM
                          ? "border-gray-900 bg-gray-900 text-white"
                          : "border-gray-300 text-gray-700 hover:border-gray-400 hover:bg-gray-50",
                      )}
                    >
                      <span className={cn("block text-[11px] font-medium", tierIndex === CUSTOM ? "text-gray-300" : "text-gray-400")}>more than</span>
                      <span className="block text-base font-bold tabular-nums sm:text-lg">
                        {fmtCount(mod.tiers[mod.tiers.length - 1].upTo)}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="rounded-3xl border border-gray-200 bg-white p-5 sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gray-400">3. Add-on</p>
              <button
                type="button"
                role="switch"
                aria-checked={withStaff}
                onClick={() => setWithStaff((v) => !v)}
                className={cn(
                  "mt-4 flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-colors sm:p-5",
                  withStaff ? "border-primary bg-primary/[0.05]" : "border-gray-200 hover:bg-gray-50",
                )}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <UserPlus className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-gray-900">Staff login</span>
                  <span className="block text-sm text-gray-500">
                    Unlimited staff accounts · <span className="font-medium text-gray-700">+{formatNpr(staffLoginPrice)} / year</span>
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative h-7 w-12 shrink-0 rounded-full transition-colors",
                    withStaff ? "bg-primary" : "bg-gray-300",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all",
                      withStaff ? "left-6" : "left-1",
                    )}
                  />
                </span>
              </button>
            </div>
          </div>

          {/* Price summary: stays in view on big screens. */}
          <aside className="lg:sticky lg:top-24">
            <div className="relative overflow-hidden rounded-3xl bg-gray-950 p-6 text-white shadow-2xl shadow-gray-900/20 sm:p-7">
              <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-[#10841E] opacity-40 blur-3xl" />
              <div className="relative">
                <div className="flex items-center gap-2 text-sm text-gray-400">
                  <mod.icon className="h-4 w-4 text-lime-300" />
                  {mod.label}
                </div>
                <p className="mt-1 text-sm font-medium text-gray-200">
                  {isFlat ? "One shop" : tier ? sizeLabel(mod, tier.upTo) : mod.moreThanLabel}
                </p>

                {tier ? (
                  <>
                    <div className="mt-6">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gray-500">First year</p>
                      <p key={`${mod.id}-${tierIndex}-${withStaff}`} className="animate-in fade-in slide-in-from-bottom-1 mt-1 text-[2.75rem] font-bold leading-none tracking-tight tabular-nums duration-300">
                        {formatNpr(tier.first + staff)}
                      </p>
                    </div>

                    <div className="mt-5 rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm text-gray-400">From year 2</span>
                        <span className="text-lg font-semibold tabular-nums text-lime-300">
                          {formatNpr(tier.renewal + staff)}
                          <span className="text-sm font-normal text-gray-400"> / year</span>
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-gray-400">
                        You pay {formatNpr(tier.first - tier.renewal)} less every year after the first.
                      </p>
                    </div>

                    {withStaff && (
                      <dl className="mt-5 space-y-2 border-t border-white/10 pt-4 text-sm">
                        <div className="flex justify-between gap-3">
                          <dt className="text-gray-400">Plan, first year</dt>
                          <dd className="tabular-nums text-gray-200">{formatNpr(tier.first)}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-gray-400">Staff login</dt>
                          <dd className="tabular-nums text-gray-200">+{formatNpr(staffLoginPrice)}</dd>
                        </div>
                      </dl>
                    )}
                  </>
                ) : (
                  <div className="mt-6">
                    <p className="text-[2.25rem] font-bold leading-none tracking-tight">Custom price</p>
                    <p className="mt-3 text-sm leading-relaxed text-gray-400">
                      For big farms we make a price that fits you. Talk to our sales team.
                    </p>
                  </div>
                )}

                <a
                  href={salesWhatsAppHref(whatsAppMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-5 text-sm font-semibold text-gray-950 transition-colors hover:bg-[#3ee07a]"
                >
                  <WhatsAppIcon className="h-5 w-5" />
                  {tier ? "Ask for this plan" : "Contact sales"}
                </a>
                <p className="mt-3 text-center text-xs text-gray-500">13% VAT included · Training and backup included</p>
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* ── All sizes ── */}
      {!isFlat && (
        <section className="px-4 pb-16 lg:pb-24">
          <div className="mx-auto max-w-5xl">
            <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{mod.label}</p>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">All sizes at a glance</h2>
              </div>
              <p className="text-sm text-gray-500">Tap a row to see it above.</p>
            </div>
            <div className="overflow-hidden rounded-3xl border border-gray-200 bg-white">
              <div className="grid grid-cols-[1.3fr_1fr_1fr] gap-3 border-b border-gray-200 bg-gray-50 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500 sm:px-6">
                <span>Farm size</span>
                <span className="text-right">First year</span>
                <span className="text-right">From year 2</span>
              </div>
              {mod.tiers.map((t, i) => {
                const active = tierIndex === i;
                return (
                  <button
                    key={t.upTo}
                    type="button"
                    onClick={() => {
                      setTierIndex(i);
                      document.getElementById("price-calculator")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={cn(
                      "grid w-full grid-cols-[1.3fr_1fr_1fr] items-center gap-3 border-b border-gray-100 px-4 py-3.5 text-left text-sm transition-colors last:border-0 sm:px-6 sm:py-4",
                      active ? "bg-primary/[0.06]" : "hover:bg-gray-50",
                    )}
                  >
                    <span className="flex items-center gap-2 font-medium text-gray-900">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", active ? "bg-primary" : "bg-gray-200")} />
                      <span>
                        Up to {fmtCount(t.upTo)}
                        <span className="hidden text-gray-400 sm:inline"> {mod.unit}</span>
                      </span>
                    </span>
                    <span className="text-right font-semibold tabular-nums text-gray-900">{formatNpr(t.first)}</span>
                    <span className="text-right tabular-nums text-gray-600">
                      {formatNpr(t.renewal)}
                      <span className="hidden text-gray-400 sm:inline"> / yr</span>
                    </span>
                  </button>
                );
              })}
              <div className="grid grid-cols-[1.3fr_2fr] items-center gap-3 bg-gray-50/60 px-4 py-3.5 text-sm sm:px-6 sm:py-4">
                <span className="font-medium text-gray-900">{mod.moreThanLabel}</span>
                <a
                  href={salesWhatsAppHref(`Hello, I want a price for Poultry360 ${mod.label} (${mod.moreThanLabel?.toLowerCase()}).`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-end gap-1 font-semibold text-primary hover:text-primary/80"
                >
                  Contact sales
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── Features ── */}
      <section className="bg-gray-50 px-4 py-16 lg:py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Every plan, every feature</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-gray-900 sm:text-4xl">
              Everything in {mod.label}
            </h2>
            <p className="mt-3 text-base text-gray-600">
              {isFlat ? "One plan with everything in it." : "A bigger farm pays more. It does not get more features. Everyone gets all of it."}
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((group) => (
              <div key={group.title} className="rounded-3xl border border-gray-200 bg-white p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <group.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 font-semibold text-gray-900">{group.title}</h3>
                <ul className="mt-3 space-y-2.5">
                  {group.items
                    .filter((item) => !isStaffLogin(item))
                    .map((item) => (
                      <li key={item} className="flex items-start gap-2 text-sm leading-snug text-gray-600">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={2.5} />
                        <span>{item}</span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="mt-6 text-center">
            <Link href={mod.detailHref} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80">
              See {mod.label} in detail
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className="px-4 py-16 lg:py-24">
        <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Questions</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-gray-900 sm:text-4xl">Good to know</h2>
            <p className="mt-3 text-base text-gray-600">Still have a question? Send us a message on WhatsApp.</p>
          </div>
          <div className="divide-y divide-gray-200 border-y border-gray-200">
            {FAQS.map((f) => (
              <details key={f.q} className="group py-1">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left font-semibold text-gray-900 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown className="h-5 w-5 shrink-0 text-gray-400 transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-5 pr-8 text-sm leading-relaxed text-gray-600">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── Final call ── */}
      <section className="px-4 pb-16 lg:pb-24">
        <div className="relative mx-auto max-w-5xl overflow-hidden rounded-[2rem] bg-[#0b3d12] px-6 py-12 text-center sm:px-12 sm:py-16">
          <div aria-hidden="true" className="pointer-events-none absolute -left-16 -top-16 h-64 w-64 rounded-full bg-[#10841E] opacity-60 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 -right-10 h-64 w-64 rounded-full bg-lime-400 opacity-20 blur-3xl" />
          <div className="relative">
            <h2 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">Not sure which plan fits you?</h2>
            <p className="mx-auto mt-3 max-w-lg text-base text-green-50/80">
              Tell us about your farm. We will help you pick the right plan.
            </p>
            <a
              href={salesWhatsAppHref("Hello, I want to know more about Poultry360 prices.")}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-8 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-6 text-sm font-semibold text-gray-950 transition-colors hover:bg-[#3ee07a]"
            >
              <WhatsAppIcon className="h-5 w-5" />
              Talk to sales on WhatsApp
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
