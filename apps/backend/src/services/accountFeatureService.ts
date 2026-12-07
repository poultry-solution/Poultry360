import { UserRole } from "@prisma/client";
import prisma from "../utils/prisma";

export const ACCOUNT_FEATURE_KEYS = {
  SELF_FEED_PRODUCTION: "SELF_FEED_PRODUCTION",
  DEALER_STAFF_OPERATIONS: "DEALER_STAFF_OPERATIONS",
  HATCHERY_STAFF_OPERATIONS: "HATCHERY_STAFF_OPERATIONS",
  FARMER_STAFF_OPERATIONS: "FARMER_STAFF_OPERATIONS",
  FARMER_PURCHASE_BILL_UPLOAD: "FARMER_PURCHASE_BILL_UPLOAD",
  FARMER_CFCR: "FARMER_CFCR",
  FARMER_LIST_FOR_SALE: "FARMER_LIST_FOR_SALE",
  HATCHERY_PURCHASE_BILL_UPLOAD: "HATCHERY_PURCHASE_BILL_UPLOAD",
  DEALER_PURCHASE_BILL_UPLOAD: "DEALER_PURCHASE_BILL_UPLOAD",
  COMPANY_PURCHASE_BILL_UPLOAD: "COMPANY_PURCHASE_BILL_UPLOAD",
  COMPANY_STAFF_OPERATIONS: "COMPANY_STAFF_OPERATIONS",
  DEALER_SUPPLIER_SETTLEMENT_SALES: "DEALER_SUPPLIER_SETTLEMENT_SALES",
  DEALER_BROILER_SALES_AND_SETTLEMENTS: "DEALER_BROILER_SALES_AND_SETTLEMENTS",
  AI_ASSISTANT: "AI_ASSISTANT",
} as const;

export type AccountFeatureKey =
  (typeof ACCOUNT_FEATURE_KEYS)[keyof typeof ACCOUNT_FEATURE_KEYS];

export interface AccountFeatureDefinition {
  key: AccountFeatureKey;
  name: string;
  description: string;
  applicableRoles: UserRole[];
  defaultEnabled: boolean;
  selfConfigurable?: boolean;
  adminConfigurable?: boolean;
}

export const ACCOUNT_FEATURE_DEFINITIONS: Record<
  AccountFeatureKey,
  AccountFeatureDefinition
> = {
  SELF_FEED_PRODUCTION: {
    key: ACCOUNT_FEATURE_KEYS.SELF_FEED_PRODUCTION,
    name: "Self-Feed Production",
    description:
      "Create Self Feed products from purchased raw materials in Farmer and Hatchery.",
    applicableRoles: [UserRole.OWNER, UserRole.HATCHERY],
    defaultEnabled: false,
  },
  DEALER_STAFF_OPERATIONS: {
    key: ACCOUNT_FEATURE_KEYS.DEALER_STAFF_OPERATIONS,
    name: "Dealer Staff Operations",
    description:
      "Manage staff login access and owner-visible business activity history.",
    applicableRoles: [UserRole.DEALER],
    defaultEnabled: true,
  },
  HATCHERY_STAFF_OPERATIONS: {
    key: ACCOUNT_FEATURE_KEYS.HATCHERY_STAFF_OPERATIONS,
    name: "Hatchery Staff Operations",
    description:
      "Manage staff login access and owner-visible business activity history.",
    applicableRoles: [UserRole.HATCHERY],
    defaultEnabled: true,
  },
  FARMER_STAFF_OPERATIONS: {
    key: ACCOUNT_FEATURE_KEYS.FARMER_STAFF_OPERATIONS,
    name: "Farmer Staff Operations",
    description:
      "Manage staff login access and owner-visible activity history across Broiler and Layer workflows.",
    applicableRoles: [UserRole.OWNER],
    defaultEnabled: true,
  },
  FARMER_PURCHASE_BILL_UPLOAD: {
    key: ACCOUNT_FEATURE_KEYS.FARMER_PURCHASE_BILL_UPLOAD,
    name: "Farmer Purchase Bill Upload",
    description:
      "Show bill image upload and bill links for Farmer supplier purchases.",
    applicableRoles: [UserRole.OWNER],
    defaultEnabled: false,
    selfConfigurable: true,
    adminConfigurable: false,
  },
  FARMER_CFCR: {
    key: ACCOUNT_FEATURE_KEYS.FARMER_CFCR,
    name: "Farmer Corrected FCR",
    description:
      "Show corrected FCR settings and results for Farmer Broiler batches.",
    applicableRoles: [UserRole.OWNER],
    defaultEnabled: false,
    selfConfigurable: true,
    adminConfigurable: false,
  },
  FARMER_LIST_FOR_SALE: {
    key: ACCOUNT_FEATURE_KEYS.FARMER_LIST_FOR_SALE,
    name: "Farmer List for Sale",
    description:
      "Show List for sale, where a Farmer posts birds or eggs for buyers on the public marketplace.",
    applicableRoles: [UserRole.OWNER],
    defaultEnabled: false,
    selfConfigurable: true,
    adminConfigurable: false,
  },
  HATCHERY_PURCHASE_BILL_UPLOAD: {
    key: ACCOUNT_FEATURE_KEYS.HATCHERY_PURCHASE_BILL_UPLOAD,
    name: "Hatchery Purchase Bill Upload",
    description:
      "Show bill image upload and bill links for Hatchery supplier purchases.",
    applicableRoles: [UserRole.HATCHERY],
    defaultEnabled: false,
    selfConfigurable: true,
    adminConfigurable: false,
  },
  DEALER_PURCHASE_BILL_UPLOAD: {
    key: ACCOUNT_FEATURE_KEYS.DEALER_PURCHASE_BILL_UPLOAD,
    name: "Dealer Purchase Bill Upload",
    description:
      "Show bill image upload and bill links for Dealer supplier purchases.",
    applicableRoles: [UserRole.DEALER],
    defaultEnabled: false,
    selfConfigurable: true,
    adminConfigurable: false,
  },
  COMPANY_PURCHASE_BILL_UPLOAD: {
    key: ACCOUNT_FEATURE_KEYS.COMPANY_PURCHASE_BILL_UPLOAD,
    name: "Company Purchase Bill Upload",
    description:
      "Show bill image upload and bill links for Company supplier purchases.",
    applicableRoles: [UserRole.COMPANY],
    defaultEnabled: false,
    selfConfigurable: true,
    adminConfigurable: false,
  },
  COMPANY_STAFF_OPERATIONS: {
    key: ACCOUNT_FEATURE_KEYS.COMPANY_STAFF_OPERATIONS,
    name: "Company Staff Operations",
    description:
      "Manage staff login access and owner-visible Company activity history.",
    applicableRoles: [UserRole.COMPANY],
    defaultEnabled: true,
  },
  DEALER_SUPPLIER_SETTLEMENT_SALES: {
    key: ACCOUNT_FEATURE_KEYS.DEALER_SUPPLIER_SETTLEMENT_SALES,
    name: "Dealer Supplier Settlement Sales",
    description:
      "Sell inventory to a Manual Company supplier and settle its outstanding balance with the sale value.",
    applicableRoles: [UserRole.DEALER],
    defaultEnabled: false,
  },
  DEALER_BROILER_SALES_AND_SETTLEMENTS: {
    key: ACCOUNT_FEATURE_KEYS.DEALER_BROILER_SALES_AND_SETTLEMENTS,
    name: "Dealer Broiler Sales & Settlement",
    description:
      "Record no-inventory Broiler sales and settle the proceeds with the Manual Customer farmer who supplied the birds.",
    applicableRoles: [UserRole.DEALER],
    defaultEnabled: false,
  },
  AI_ASSISTANT: {
    key: ACCOUNT_FEATURE_KEYS.AI_ASSISTANT,
    name: "AI Assistant",
    description:
      "In-app AI assistant for read-only questions about dealer data. Beta — admin-controlled per account.",
    applicableRoles: [UserRole.DEALER],
    defaultEnabled: false,
    adminConfigurable: true,
    selfConfigurable: false,
  },
};

export const getAccountFeatureDefinition = (featureKey: string) =>
  ACCOUNT_FEATURE_DEFINITIONS[featureKey as AccountFeatureKey] ?? null;

export const getResolvedAccountFeatures = async (
  accountId: string,
  role: UserRole,
) => {
  const definitions = Object.values(ACCOUNT_FEATURE_DEFINITIONS).filter(
    (definition) => definition.applicableRoles.includes(role),
  );
  if (definitions.length === 0) return [];

  const records = await prisma.accountFeature.findMany({
    where: {
      accountId,
      featureKey: { in: definitions.map((definition) => definition.key) },
    },
    select: { featureKey: true, enabled: true, updatedAt: true },
  });
  const recordsByKey = new Map(
    records.map((record) => [record.featureKey, record]),
  );

  return definitions.map((definition) => {
    const record = recordsByKey.get(definition.key);
    return {
      key: definition.key,
      name: definition.name,
      description: definition.description,
      enabled: record?.enabled ?? definition.defaultEnabled,
      updatedAt: record?.updatedAt ?? null,
    };
  });
};

export const getAdminResolvedAccountFeatures = async (
  accountId: string,
  role: UserRole,
) => {
  const features = await getResolvedAccountFeatures(accountId, role);
  return features.filter(
    (feature) =>
      ACCOUNT_FEATURE_DEFINITIONS[feature.key].adminConfigurable !== false,
  );
};

export const isAccountFeatureEnabled = async (
  accountId: string,
  featureKey: AccountFeatureKey,
) => {
  const record = await prisma.accountFeature.findUnique({
    where: { accountId_featureKey: { accountId, featureKey } },
    select: { enabled: true },
  });
  return (
    record?.enabled ?? ACCOUNT_FEATURE_DEFINITIONS[featureKey].defaultEnabled
  );
};

export const setAccountFeature = async (input: {
  accountId: string;
  featureKey: AccountFeatureKey;
  enabled: boolean;
  updatedById: string;
}) => {
  const record = await prisma.accountFeature.upsert({
    where: {
      accountId_featureKey: {
        accountId: input.accountId,
        featureKey: input.featureKey,
      },
    },
    update: {
      enabled: input.enabled,
      updatedById: input.updatedById,
    },
    create: input,
  });
  const definition = ACCOUNT_FEATURE_DEFINITIONS[input.featureKey];
  return {
    key: definition.key,
    name: definition.name,
    description: definition.description,
    enabled: record.enabled,
    updatedAt: record.updatedAt,
  };
};
