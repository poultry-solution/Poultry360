"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/common/lib/utils";
import {
  Home,
  Building2,
  Layers,
  Users,
  Package,
  MessageCircle,
  ChevronLeft,
  Receipt,
  BarChart3,
  DollarSign,
  Truck,
  FileText,
  CreditCard,
  Tag,
  KeyRound,
  ShoppingCart,
  Factory,
  Egg,
  Bird,
  FlaskConical,
  Wallet,
  Star,
  Settings,
  PlayCircle,
  Sparkles,
} from "lucide-react";
import { Button } from "@/common/components/ui/button";
import { useAuth } from "@/common/store/store";
import type { StaffPermission } from "@/common/store/store";
import { LucideIcon } from "lucide-react";
import { useI18n } from "@/i18n/useI18n";
import {
  ACCOUNT_FEATURE_KEYS,
  useGetAccountFeatures,
  type AccountFeatureKey,
} from "@/fetchers/accountFeatureQueries";

// Navigation item type
export interface NavigationItem {
  nameKey: string;
  href: string;
  icon: LucideIcon;
  requiredFeature?: AccountFeatureKey;
  requiredStaffPermission?: StaffPermission;
  ownerOnly?: boolean;
}

// Role-based navigation configurations
export const farmerNavigation: NavigationItem[] = [
  { nameKey: "sidebar.nav.home", href: "/farmer/dashboard/home", icon: Home, requiredStaffPermission: "FARMER_MANAGE_OPERATIONS" },
  {
    nameKey: "sidebar.nav.farms",
    href: "/farmer/dashboard/farms",
    icon: Building2,
    requiredStaffPermission: "FARMER_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.batches",
    href: "/farmer/dashboard/batches",
    icon: Layers,
    requiredStaffPermission: "FARMER_MANAGE_OPERATIONS",
  },

  {
    nameKey: "sidebar.nav.supplierLedger",
    href: "/farmer/dashboard/supplier-ledger",
    icon: Truck,
    requiredStaffPermission: "FARMER_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.salesLedger",
    href: "/farmer/dashboard/sales-ledger",
    icon: Receipt,
    requiredStaffPermission: "FARMER_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.inventory",
    href: "/farmer/dashboard/inventory",
    icon: Package,
    requiredStaffPermission: "FARMER_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.production",
    href: "/farmer/dashboard/production",
    icon: Factory,
    requiredFeature: ACCOUNT_FEATURE_KEYS.SELF_FEED_PRODUCTION,
    requiredStaffPermission: "FARMER_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.staffManagement",
    href: "/farmer/dashboard/staff",
    icon: Users,
    requiredStaffPermission: "FARMER_VIEW_STAFF_MANAGEMENT",
  },
  {
    nameKey: "sidebar.nav.staffAccess",
    href: "/farmer/dashboard/staff-access",
    icon: KeyRound,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.FARMER_STAFF_OPERATIONS,
  },
  {
    nameKey: "sidebar.nav.activity",
    href: "/farmer/dashboard/activity",
    icon: FileText,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.FARMER_STAFF_OPERATIONS,
  },
  {
    nameKey: "sidebar.nav.cashAndBank",
    href: "/farmer/dashboard/cashflow",
    icon: Wallet,
    requiredStaffPermission: "FARMER_VIEW_CASH_HISTORY",
  },
  {
    nameKey: "sidebar.nav.listForSale",
    href: "/farmer/dashboard/list-for-sale",
    icon: Tag,
    requiredFeature: ACCOUNT_FEATURE_KEYS.FARMER_LIST_FOR_SALE,
    requiredStaffPermission: "FARMER_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.analytics",
    href: "/farmer/dashboard/analytics",
    icon: BarChart3,
    requiredStaffPermission: "FARMER_VIEW_ANALYTICS",
  },
  {
    nameKey: "sidebar.nav.tutorials",
    href: "/farmer/dashboard/tutorials",
    icon: PlayCircle,
  },
];

export const dealerNavigation: NavigationItem[] = [
  { nameKey: "sidebar.nav.home", href: "/dealer/dashboard/home", icon: Home },
  {
    nameKey: "sidebar.nav.companies",
    href: "/dealer/dashboard/company",
    icon: Building2,
  },
  {
    nameKey: "sidebar.nav.inventory",
    href: "/dealer/dashboard/inventory",
    icon: Package,
  },
  {
    nameKey: "sidebar.nav.customers",
    href: "/dealer/dashboard/customers",
    icon: Users,
  },
  {
    nameKey: "sidebar.nav.sales",
    href: "/dealer/dashboard/sales",
    icon: Receipt,
  },
  {
    nameKey: "sidebar.nav.staffAccess",
    href: "/dealer/dashboard/staff-access",
    icon: KeyRound,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.DEALER_STAFF_OPERATIONS,
  },
  {
    nameKey: "sidebar.nav.activity",
    href: "/dealer/dashboard/activity",
    icon: FileText,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.DEALER_STAFF_OPERATIONS,
  },
  {
    nameKey: "sidebar.nav.staffManagement",
    href: "/dealer/dashboard/staff",
    icon: Users,
    requiredStaffPermission: "DEALER_VIEW_STAFF_MANAGEMENT",
  },
  {
    nameKey: "sidebar.nav.cashAndBank",
    href: "/dealer/dashboard/cashflow",
    icon: Wallet,
    // Cash details are private by default for staff. Dealer owners always see it.
    requiredStaffPermission: "DEALER_VIEW_CASH_HISTORY",
  },
  {
    nameKey: "sidebar.nav.analytics",
    href: "/dealer/dashboard/analytics",
    icon: BarChart3,
    requiredStaffPermission: "DEALER_VIEW_FINANCIAL_SUMMARIES",
  },
  {
    nameKey: "sidebar.nav.tutorials",
    href: "/dealer/dashboard/tutorials",
    icon: PlayCircle,
  },
];

export const companyNavigation: NavigationItem[] = [
  { nameKey: "sidebar.nav.home", href: "/company/dashboard/home", icon: Home, requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS" },
  {
    nameKey: "sidebar.nav.supplierLedger",
    href: "/company/dashboard/suppliers",
    icon: FileText,
    requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.purchases",
    href: "/company/dashboard/purchases",
    icon: ShoppingCart,
    requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.production",
    href: "/company/dashboard/production",
    icon: Factory,
    requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.products",
    href: "/company/dashboard/products",
    icon: Package,
    requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS",
  },

  {
    nameKey: "sidebar.nav.dealers",
    href: "/company/dashboard/dealers",
    icon: Users,
    requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.sales",
    href: "/company/dashboard/sales",
    icon: Receipt,
    requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.payments",
    href: "/company/dashboard/payments",
    icon: DollarSign,
    requiredStaffPermission: "COMPANY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.cashAndBank",
    href: "/company/dashboard/cashflow",
    icon: Wallet,
    // Cash details are private by default for staff. Company owners always see it.
    requiredStaffPermission: "COMPANY_VIEW_CASH_HISTORY",
  },
  {
    nameKey: "sidebar.nav.analytics",
    href: "/company/dashboard/analytics",
    icon: BarChart3,
    requiredStaffPermission: "COMPANY_VIEW_ANALYTICS",
  },
  {
    nameKey: "sidebar.nav.staffManagement",
    href: "/company/dashboard/staff",
    icon: Users,
    requiredStaffPermission: "COMPANY_VIEW_STAFF_MANAGEMENT",
  },
  {
    nameKey: "sidebar.nav.staffAccess",
    href: "/company/dashboard/staff-access",
    icon: KeyRound,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.COMPANY_STAFF_OPERATIONS,
  },
  {
    nameKey: "sidebar.nav.activity",
    href: "/company/dashboard/activity",
    icon: FileText,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.COMPANY_STAFF_OPERATIONS,
  },
];

export const hatcheryNavigation: NavigationItem[] = [
  { nameKey: "sidebar.nav.home", href: "/hatchery/dashboard/home", icon: Home },
  {
    nameKey: "sidebar.nav.hatcherySupplierLedger",
    href: "/hatchery/dashboard/supplier-ledger",
    icon: Truck,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.hatcheryInventory",
    href: "/hatchery/dashboard/inventory",
    icon: Package,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.production",
    href: "/hatchery/dashboard/production",
    icon: Factory,
    requiredFeature: ACCOUNT_FEATURE_KEYS.SELF_FEED_PRODUCTION,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.hatcheryBatches",
    href: "/hatchery/dashboard/batches",
    icon: Layers,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.hatcheryIncubations",
    href: "/hatchery/dashboard/incubations",
    icon: FlaskConical,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.hatcheryEggInventory",
    href: "/hatchery/dashboard/egg-inventory",
    icon: Egg,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.hatcheryProducedChicks",
    href: "/hatchery/dashboard/produced-chicks",
    icon: Bird,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.hatcheryEggTypes",
    href: "/hatchery/dashboard/egg-types",
    icon: Tag,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.hatcheryParties",
    href: "/hatchery/dashboard/parties",
    icon: Users,
    requiredStaffPermission: "HATCHERY_MANAGE_OPERATIONS",
  },
  {
    nameKey: "sidebar.nav.staffManagement",
    href: "/hatchery/dashboard/staff",
    icon: Users,
    requiredStaffPermission: "HATCHERY_VIEW_STAFF_MANAGEMENT",
  },
  {
    nameKey: "sidebar.nav.cashAndBank",
    href: "/hatchery/dashboard/cashflow",
    icon: Wallet,
    requiredStaffPermission: "HATCHERY_VIEW_CASH_HISTORY",
  },
  {
    nameKey: "sidebar.nav.staffAccess",
    href: "/hatchery/dashboard/staff-access",
    icon: KeyRound,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.HATCHERY_STAFF_OPERATIONS,
  },
  {
    nameKey: "sidebar.nav.activity",
    href: "/hatchery/dashboard/activity",
    icon: FileText,
    ownerOnly: true,
    requiredFeature: ACCOUNT_FEATURE_KEYS.HATCHERY_STAFF_OPERATIONS,
  },
  {
    nameKey: "sidebar.nav.analytics",
    href: "/hatchery/dashboard/analytics",
    icon: BarChart3,
    requiredStaffPermission: "HATCHERY_VIEW_ANALYTICS",
  },
  {
    nameKey: "sidebar.nav.tutorials",
    href: "/hatchery/dashboard/tutorials",
    icon: PlayCircle,
  },
];

const adminNavigation: NavigationItem[] = [
  {
    nameKey: "sidebar.nav.overview",
    href: "/admin/dashboard",
    icon: BarChart3,
  },
  { nameKey: "sidebar.nav.users", href: "/admin/dashboard/users", icon: Users },
  { nameKey: "sidebar.nav.financial", href: "/admin/dashboard/finances", icon: Wallet },
  { nameKey: "sidebar.nav.activity", href: "/admin/dashboard/activity", icon: FileText },
  {
    nameKey: "sidebar.nav.paymentApprovals",
    href: "/admin/dashboard/payment-approvals",
    icon: CreditCard,
  },
  {
    nameKey: "sidebar.nav.enquiries",
    href: "/admin/dashboard/enquiries",
    icon: MessageCircle,
  },
  {
    nameKey: "sidebar.nav.reviews",
    href: "/admin/dashboard/reviews",
    icon: Star,
  },
  {
    nameKey: "AI Assistant",
    href: "/admin/dashboard/assistant",
    icon: Sparkles,
  },
  {
    nameKey: "Blog",
    href: "/admin/dashboard/blog",
    icon: FileText,
  },
  {
    nameKey: "topbar.settings",
    href: "/admin/dashboard/settings",
    icon: Settings,
  },
];

interface SidebarProps {
  role?:
    | "OWNER"
    | "SUPER_ADMIN"
    | "DEALER"
    | "COMPANY"
    | "HATCHERY";
  isCollapsed?: boolean;
  onToggle?: () => void;
}

export default function Sidebar({
  role,
  isCollapsed = false,
  onToggle,
}: SidebarProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const { t } = useI18n();

  // Get navigation based on role
  const getNavigation = () => {
    if (role === "SUPER_ADMIN") return adminNavigation;
    if (role === "DEALER") return dealerNavigation;
    if (role === "COMPANY") return companyNavigation;
    if (role === "HATCHERY") return hatcheryNavigation;
    return farmerNavigation; // Default to farmer navigation
  };

  const unfilteredNavigation = getNavigation();
  const hasFeatureGatedNavigation = unfilteredNavigation.some(
    (item) => item.requiredFeature
  );
  const { data: accountFeaturesData } = useGetAccountFeatures({
    enabled: hasFeatureGatedNavigation,
  });
  const enabledFeatures = new Set(
    accountFeaturesData?.data
      .filter((feature) => feature.enabled)
      .map((feature) => feature.key) ?? []
  );
  const navigation = unfilteredNavigation.filter(
    (item) =>
      (!item.requiredFeature || enabledFeatures.has(item.requiredFeature)) &&
      (!item.ownerOnly || user?.isStaff !== true) &&
      (!item.requiredStaffPermission || user?.isStaff !== true || user.permissions?.includes(item.requiredStaffPermission))
  );

  // Get role display info
  const getRoleInfo = () => {
    const userTitle = user?.isStaff ? t("sidebar.roles.staff.userTitle") : undefined;
    if (role === "SUPER_ADMIN") {
      return {
        subtitle: t("sidebar.roles.admin.subtitle"),
        userTitle: userTitle ?? t("sidebar.roles.admin.userTitle"),
      };
    }
    if (role === "DEALER") {
      return {
        subtitle: t("sidebar.roles.dealer.subtitle"),
        userTitle: userTitle ?? t("sidebar.roles.dealer.userTitle"),
      };
    }
    if (role === "COMPANY") {
      return {
        subtitle: t("sidebar.roles.company.subtitle"),
        userTitle: userTitle ?? t("sidebar.roles.company.userTitle"),
      };
    }
    if (role === "HATCHERY") {
      return {
        subtitle: t("sidebar.roles.hatchery.subtitle"),
        userTitle: userTitle ?? t("sidebar.roles.hatchery.userTitle"),
      };
    }
    return {
      subtitle: t("sidebar.roles.farmer.subtitle"),
      userTitle: userTitle ?? t("sidebar.roles.farmer.userTitle"),
    };
  };

  const roleInfo = getRoleInfo();

  return (
    <div
      className={cn(
        "flex h-full flex-col bg-white border-r transition-all duration-300 ease-in-out",
        // Base positioning: off-canvas on mobile, static on desktop
        "fixed inset-y-0 left-0 z-50 w-64 md:static",
        // Mobile transform (slide in/out)
        isCollapsed ? "-translate-x-full md:translate-x-0" : "translate-x-0",
        // Desktop width collapse/expand
        isCollapsed ? "md:w-0 md:overflow-hidden" : "md:w-64",
      )}
    >
      {/* Logo and Company Name */}
      <div className="flex h-16 items-center justify-between border-b px-6 min-w-0">
        <div className="flex items-center space-x-3 min-w-0">
          <div className="min-w-0">
            <h1 className=" text-foreground font-[family-name:var(--font-caveat)] text-4xl">
              Poultry360
            </h1>
            <p className="truncate text-xs text-muted-foreground">{roleInfo.subtitle}</p>
          </div>
        </div>

        {/* Collapse Button */}
        {onToggle && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggle}
            className="cursor-pointer h-8 w-8 flex-shrink-0 hover:bg-gray-100 hover:shadow-sm transition-all duration-200"
            title={t("sidebar.collapse")}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* User Info Display */}
      <div className="px-6 py-4 border-b min-w-0">
        <p className="text-sm font-medium text-foreground">
          {user?.isStaff && (user.dealer?.name || user.hatchery?.name || user.farmer?.name || user.company?.name)
            ? user.dealer?.name || user.hatchery?.name || user.farmer?.name || user.company?.name
            : user?.companyName || user?.name}
        </p>
        <p className="text-xs text-muted-foreground">{roleInfo.userTitle}</p>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 px-3 py-4 min-w-0">
        {navigation.map((item) => {
          // More precise active state logic
          let isActive = false;

          if (item.href === "/admin/dashboard") {
            // For admin overview, only active if exactly on /admin/dashboard
            isActive = pathname === "/admin/dashboard";
          } else if (item.href === "/farmer/dashboard/home") {
            // For farmer home, only active if exactly on /farmer/dashboard/home
            isActive = pathname === "/farmer/dashboard/home";
          } else if (item.href === "/dealer/dashboard/home") {
            // For dealer home, only active if exactly on /dealer/dashboard/home
            isActive = pathname === "/dealer/dashboard/home";
          } else if (item.href === "/company/dashboard/home") {
            // For company home, only active if exactly on /company/dashboard/home
            isActive = pathname === "/company/dashboard/home";
          } else {
            // For all other routes, use the original logic (exact match or sub-routes)
            isActive =
              pathname === item.href || pathname.startsWith(item.href + "/");
          }

          return (
            <Link
              key={item.nameKey}
              href={item.href}
              className={cn(
                "cursor-pointer group flex items-center px-3 py-2 text-sm font-medium rounded-md transition-all duration-200",
                isActive
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted hover:shadow-sm hover:scale-[1.02]",
              )}
            >
              <item.icon
                className={cn(
                  "mr-3 h-5 w-5 flex-shrink-0",
                  isActive
                    ? "text-primary-foreground"
                    : "text-muted-foreground group-hover:text-foreground",
                )}
              />
              <span className="flex-1">{t(item.nameKey)}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
