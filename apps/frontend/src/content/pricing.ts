// Prices for the public /pricing page. All amounts are in NPR and already include 13% VAT.
// "first" is the first-year price, "renewal" is the yearly price from year 2.
import type { LucideIcon } from "lucide-react";
import { Bird, Egg, ShoppingBag, Thermometer } from "lucide-react";

export type PriceTier = {
  /** Most birds this plan covers. */
  upTo: number;
  first: number;
  renewal: number;
};

export type PricingModule = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** What the capacity counts, e.g. "birds" or "parent birds". Empty for flat-price modules. */
  unit: string;
  detailHref: string;
  tiers: PriceTier[];
  /** Shown as the last card: bigger farms ask sales for a quote. */
  moreThanLabel?: string;
};

const k = (n: number) => n * 1000;

export const pricingModules: PricingModule[] = [
  {
    id: "broiler",
    label: "Broiler Farm",
    icon: Bird,
    unit: "birds",
    detailHref: "/broiler-farm-software",
    tiers: [
      { upTo: 5000, first: k(12), renewal: k(9) },
      { upTo: 10000, first: k(22), renewal: k(11.5) },
      { upTo: 15000, first: k(28), renewal: k(19) },
      { upTo: 20000, first: k(48), renewal: k(22) },
      { upTo: 25000, first: k(58), renewal: k(27.5) },
      { upTo: 30000, first: k(68), renewal: k(34) },
      { upTo: 50000, first: k(78), renewal: k(39) },
    ],
    moreThanLabel: "More than 50,000 birds",
  },
  {
    id: "layer",
    label: "Layer Farm",
    icon: Egg,
    unit: "birds",
    detailHref: "/layer-farm-software",
    tiers: [
      { upTo: 5000, first: k(12), renewal: k(9) },
      { upTo: 10000, first: k(22), renewal: k(14) },
      { upTo: 15000, first: k(38), renewal: k(19) },
      { upTo: 20000, first: k(48), renewal: k(24) },
      { upTo: 25000, first: k(58), renewal: k(29) },
      { upTo: 30000, first: k(78), renewal: k(39) },
      { upTo: 50000, first: k(88), renewal: k(44) },
    ],
    moreThanLabel: "More than 50,000 birds",
  },
  {
    id: "hatchery",
    label: "Hatchery",
    icon: Thermometer,
    unit: "parent birds",
    detailHref: "/hatchery-software",
    tiers: [
      { upTo: 5000, first: k(22), renewal: k(14) },
      { upTo: 10000, first: k(38), renewal: k(19) },
      { upTo: 15000, first: k(58), renewal: k(29) },
      { upTo: 20000, first: k(78), renewal: k(39) },
    ],
    moreThanLabel: "More than 20,000 parent birds",
  },
  {
    id: "dealer",
    label: "Feed Dealer",
    icon: ShoppingBag,
    unit: "",
    detailHref: "/feed-dealer-software",
    tiers: [{ upTo: 0, first: k(18), renewal: k(12) }],
  },
];

/** Extra for any module: unlimited staff accounts. */
export const staffLoginPrice = k(6);

export const salesWhatsAppNumber = "9779705428337";

export function salesWhatsAppHref(message: string) {
  return `https://wa.me/${salesWhatsAppNumber}?text=${encodeURIComponent(message)}`;
}

export function formatNpr(amount: number) {
  return `रू ${amount.toLocaleString("en-IN")}`;
}
