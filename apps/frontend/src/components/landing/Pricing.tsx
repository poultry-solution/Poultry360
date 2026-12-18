"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import { cn } from "@/common/lib/utils";
import BookDemoModal from "@/components/landing/BookDemoModal";
import { landingModules } from "@/content/landingModules";
import { formatNpr, pricingModules } from "@/content/pricing";

// Lowest first-year price per module, for the "from रू X" line. Modules without a price (feed mill) get none.
const fromPrice = (id: string) => {
  const m = pricingModules.find((p) => p.id === id);
  return m ? Math.min(...m.tiers.map((t) => t.first)) : null;
};

export default function Modules() {
  const [activeId, setActiveId] = useState(landingModules[0].id);
  const [bookDemoOpen, setBookDemoOpen] = useState(false);

  const active = landingModules.find((m) => m.id === activeId) ?? landingModules[0];
  const Icon = active.icon;
  const price = fromPrice(active.id);

  return (
    <section id="modules" className="scroll-mt-20 bg-gradient-to-b from-white via-gray-50/80 to-white py-16 lg:py-24">
      <div className="mx-auto max-w-6xl px-4 lg:px-6">
        <div className="mx-auto mb-10 max-w-2xl text-center lg:mb-14">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Modules</p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl lg:text-[2.75rem] lg:leading-[1.15]">
            Built for every role in the poultry chain
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-base text-gray-500 sm:text-lg">Choose your business. See what you get.</p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[280px_1fr] lg:gap-6">
          {/* Role picker: a grid on phones, a list on the left from lg up. */}
          <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-col lg:gap-1.5">
            {landingModules.map((m) => {
              const isActive = m.id === active.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveId(m.id)}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-2xl border p-3 text-left transition-all lg:p-3.5",
                    isActive
                      ? "border-primary/30 bg-white shadow-[0_10px_30px_-12px_rgba(11,61,18,0.35)] ring-1 ring-primary/20"
                      : "border-gray-200 bg-white hover:border-gray-300 lg:border-transparent lg:bg-transparent lg:hover:bg-white",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors lg:h-11 lg:w-11",
                      isActive ? "bg-primary text-white" : "bg-gray-100 text-gray-500 group-hover:text-gray-700",
                    )}
                  >
                    <m.icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm font-semibold lg:text-[15px]", isActive ? "text-gray-900" : "text-gray-700")}>
                      {m.label}
                    </span>
                    <span className="hidden truncate text-xs text-gray-400 sm:block">{m.eyebrow}</span>
                  </span>
                  <ChevronRight
                    className={cn(
                      "hidden h-4 w-4 shrink-0 transition-all lg:block",
                      isActive ? "translate-x-0 text-primary" : "-translate-x-1 text-gray-300 opacity-0 group-hover:opacity-100",
                    )}
                  />
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setBookDemoOpen(true)}
              className="col-span-2 mt-2 hidden rounded-2xl border border-dashed border-gray-300 p-4 text-left transition-colors hover:border-primary/40 hover:bg-white lg:block"
            >
              <span className="block text-sm font-semibold text-gray-900">Not sure where to start?</span>
              <span className="mt-0.5 inline-flex items-center gap-1 text-sm font-medium text-primary">
                Book a free demo
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </button>
          </div>

          {/* Showcase */}
          <div key={active.id} className="animate-in fade-in slide-in-from-bottom-2 overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-sm duration-300">
            <div className="relative overflow-hidden bg-[#0b3d12] p-6 text-white sm:p-8">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-[0.07]"
                style={{
                  backgroundImage:
                    "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
                  backgroundSize: "36px 36px",
                }}
              />
              <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[#10841E] opacity-60 blur-3xl" />
              <Icon aria-hidden="true" className="pointer-events-none absolute -bottom-8 right-6 h-40 w-40 text-white opacity-[0.06]" strokeWidth={1.25} />

              <div className="relative">
                <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-lime-200 ring-1 ring-white/10">
                  <Icon className="h-3.5 w-3.5" />
                  {active.eyebrow}
                </span>
                <h3 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">{active.label}</h3>
                <p className="mt-2 max-w-xl text-base leading-relaxed text-green-50/80">{active.description}</p>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <Link
                    href={active.signupHref}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white px-5 text-sm font-semibold text-[#0b3d12] transition-colors hover:bg-lime-100"
                  >
                    Get started
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  {active.detailHref && (
                    <Link
                      href={active.detailHref}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 text-sm font-semibold text-white ring-1 ring-white/25 transition-colors hover:bg-white/10"
                    >
                      View module details
                    </Link>
                  )}
                  {price !== null && (
                    <Link
                      href="/pricing"
                      className="inline-flex items-center justify-center gap-1 text-sm text-green-50/80 transition-colors hover:text-white sm:ml-auto"
                    >
                      from <span className="font-semibold text-lime-300">{formatNpr(price)}</span> / year
                      <span className="mx-1 text-white/30">·</span>
                      <span className="font-medium underline decoration-white/30 underline-offset-4">See prices</span>
                    </Link>
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-px bg-gray-100 sm:grid-cols-2">
              {active.groups.map((group) => (
                <div key={group.title} className="bg-white p-5 sm:p-6">
                  <div className="mb-4 flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <group.icon className="h-4 w-4" />
                    </span>
                    <h4 className="font-semibold text-gray-900">{group.title}</h4>
                    <span className="ml-auto rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">
                      {group.items.length}
                    </span>
                  </div>
                  <ul className="space-y-2.5">
                    {group.items.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-sm leading-snug text-gray-600">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={2.5} />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
                          </div>
          </div>
        </div>

        <div className="mt-8 flex justify-center lg:hidden">
          <button
            type="button"
            onClick={() => setBookDemoOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
          >
            Book a free demo
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <BookDemoModal open={bookDemoOpen} onOpenChange={setBookDemoOpen} />
      </div>
    </section>
  );
}
