export enum BusinessType {
  Restaurant = 0,
  Retail = 1,
  Wholesale = 2
}

export enum SubscriptionPlan {
  Basic = 0,
  Standard = 1,
  Premium = 2,
  Enterprise = 3
}

export interface TenantDto {
  id: string;
  name: string;
  slug: string;
  businessType: BusinessType;
  plan: SubscriptionPlan;
  isActive: boolean;
  logoUrl: string | null;
}

export enum ReceiptTemplate {
  Compact = 0,
  Classic = 1
}

export interface CompanyDto {
  id: string;
  name: string;
  legalName: string;
  defaultCurrency: string;
  taxRegistrationNumber: string | null;
  isActive: boolean;
}

export interface CreateCompanyRequest {
  name: string;
  legalName: string;
  defaultCurrency: string;
  taxRegistrationNumber: string | null;
  /** SuperAdmin-only: create in this tenant instead of the caller's own. */
  tenantId?: string;
}

export interface UpdateCompanyRequest extends CreateCompanyRequest {
  id: string;
}

export interface LocationDto {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  timeZone: string;
}

export interface BranchDto {
  id: string;
  companyId: string;
  name: string;
  code: string;
  phoneNumber: string | null;
  location: LocationDto;
  isActive: boolean;
  receiptTemplate: ReceiptTemplate;
  receiptFooterText: string | null;
}

export interface CreateBranchRequest {
  companyId: string;
  name: string;
  code: string;
  phoneNumber: string | null;
  location: LocationDto;
  /** SuperAdmin-only: create in this tenant instead of the caller's own. */
  tenantId?: string;
}

export interface UpdateBranchRequest extends Omit<CreateBranchRequest, 'companyId'> {
  id: string;
  receiptTemplate?: ReceiptTemplate | null;
  receiptFooterText?: string | null;
  isActive?: boolean | null;
}

// Users -----------------------------------------------------------

export interface UserDto {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  roles: string[];
  branchIds: string[];
  maxDiscountPercent: number | null;
}

export interface CreateUserRequest {
  email: string;
  fullName: string;
  password: string;
  roles: string[];
  branchIds?: string[];
  maxDiscountPercent?: number | null;
}

export interface UpdateUserRequest {
  fullName: string;
  isActive: boolean;
  roles: string[];
  branchIds?: string[];
  maxDiscountPercent?: number | null;
}

export interface ResetPasswordRequest {
  newPassword: string;
}

export interface RoleDto {
  name: string;
}

export interface RoleDetailsDto {
  id: string;
  name: string;
  isBuiltIn: boolean;
  userCount: number;
  permissions: string[];
}

export interface PermissionDescriptor {
  key: string;
  area: string;
}

// Business Settings ---------------------------------------------

/** Reward points expiry unit on the API: Day=0, Month=1, Year=2. */
export enum RewardPointsExpiryUnit {
  Day = 0,
  Month = 1,
  Year = 2,
}

export interface BusinessSettingsDto {
  defaultCurrency: string;
  defaultTimezone: string;
  fiscalYearStartMonth: number;
  fiscalYearStartDay: number;
  taxLabel: string;
  defaultTaxRateId: string | null;
  // Reward points (UP-aligned)
  rewardPointsEnabled: boolean;
  rewardPointsName: string;
  rewardPointsAmountPerPoint: number;
  rewardPointsMinOrderForEarn: number;
  rewardPointsMaxPerOrder: number | null;
  rewardPointsRedeemValue: number;
  rewardPointsMinOrderForRedeem: number;
  rewardPointsMinRedeem: number | null;
  rewardPointsMaxRedeem: number | null;
  rewardPointsExpiryPeriod: number | null;
  rewardPointsExpiryUnit: RewardPointsExpiryUnit;
  // Prefixes
  salesPrefix: string;
  purchasePrefix: string;
  expensePrefix: string;
  customerPrefix: string;
  posShowStockLevel: boolean;
  // Printers
  kot1PrinterName: string | null;
  kot2PrinterName: string | null;
  receiptPrinterName: string | null;
}

export type UpdateBusinessSettingsRequest = BusinessSettingsDto;

// Platform (SuperAdmin) ----------------------------------------

export interface PlatformTenantListItem {
  id: string;
  name: string;
  slug: string;
  businessType: BusinessType;
  plan: SubscriptionPlan;
  isActive: boolean;
  logoUrl: string | null;
  createdAt: string;
  companyCount: number;
  branchCount: number;
  userCount: number;
}

export interface PlatformTenantDetails extends PlatformTenantListItem {
  adminEmail: string | null;
}

export interface CreatePlatformTenantRequest {
  name: string;
  slug: string;
  businessType: BusinessType;
  plan: SubscriptionPlan;
  adminEmail: string;
  adminFullName: string;
  adminPassword: string;
  /** Required first location — a business can't trade without one. Seeds a default company to own it. */
  location: CreateTenantLocationRequest;
}

export interface CreateTenantLocationRequest {
  name: string;
  code: string;
  phoneNumber?: string | null;
  addressLine1?: string | null;
  city?: string | null;
  country?: string | null;
  timeZone: string;
  /** The store admin for this location — a real person at the customer. */
  adminEmail: string;
  adminFullName: string;
  adminPassword: string;
}

/**
 * Result of creating a business. `supportPassword` is readable exactly once, here —
 * the API never returns it again.
 */
export interface PlatformTenantCreated {
  tenant: PlatformTenantDetails;
  branchId: string;
  branchName: string;
  supportEmail: string;
  supportPassword: string | null;
  locationAdminEmail: string;
}

export interface UpdatePlatformTenantRequest {
  name: string;
  plan: SubscriptionPlan;
}

export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  errors?: Record<string, string[]>;
}

// Catalog ----------------------------------------------------------

export interface CategoryDto {
  id: string;
  name: string;
  displayOrder: number;
  parentCategoryId: string | null;
  parentName: string | null;
  kitchenStationId: string | null;
  depth: number;
  fullPath: string;
  isActive: boolean;
}

export interface CreateCategoryRequest {
  name: string;
  displayOrder: number;
  parentCategoryId?: string | null;
  kitchenStationId?: string | null;
}

export interface UpdateCategoryRequest extends CreateCategoryRequest {
  id: string;
}

// Kitchen Stations -------------------------------------------------

export interface KitchenStationDto {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  displayOrder: number;
  description: string | null;
  isActive: boolean;
  /** Where this station's slips print: a Windows printer name on the till's PC, or tcp://host:port. */
  printerName: string | null;
}

export interface CreateKitchenStationRequest {
  branchId: string;
  name: string;
  displayOrder: number;
  description: string | null;
  printerName: string | null;
}

export interface UpdateKitchenStationRequest {
  id: string;
  name: string;
  displayOrder: number;
  description: string | null;
  printerName: string | null;
}

export interface UnitGroupDto {
  id: string;
  name: string;
  unitCount: number;
  isActive: boolean;
}

export interface CreateUnitGroupRequest {
  name: string;
}

export interface UpdateUnitGroupRequest extends CreateUnitGroupRequest {
  id: string;
}

export interface UnitDto {
  id: string;
  groupId: string;
  groupName: string;
  code: string;
  name: string;
  conversionFactor: number;
  isBase: boolean;
  isActive: boolean;
}

export interface CreateUnitRequest {
  groupId: string;
  code: string;
  name: string;
  conversionFactor: number;
}

export interface UpdateUnitRequest extends CreateUnitRequest {
  id: string;
}

export enum ProductType {
  Goods = 0,
  Service = 1,
  Combo = 2,
  Modifier = 3
}

export interface ProductDto {
  id: string;
  categoryId: string;
  unitId: string;
  brandId: string | null;
  taxRateId: string | null;
  /** Optional — null when the business doesn't code this product. */
  sku: string | null;
  name: string;
  description: string | null;
  barcode: string | null;
  basePriceAmount: number;
  basePriceCurrency: string;
  costPriceAmount: number | null;
  costPriceCurrency: string | null;
  type: ProductType;
  typeName: string;
  imageUrl: string | null;
  hsnCode: string | null;
  reorderPoint: number | null;
  weight: number | null;
  isTaxable: boolean;
  isSold: boolean;
  isPurchased: boolean;
  isActive: boolean;
  isAvailable: boolean;
  isStockTracked: boolean;
  mergeItem: boolean;
  /** False = the POS refuses to sell this once stock hits zero. */
  allowNegativeStock: boolean;
  printOnKot1: boolean;
  printOnKot2: boolean;
  barcodes: ProductBarcodeDto[];
  /**
   * What this sells for at the branch that was asked about, after price rules. Equals
   * basePriceAmount when no rule applies or no branch was named.
   */
  effectivePriceAmount: number;
  /** The price rule that won, if any — worth showing on a POS tile. */
  appliedRuleName: string | null;
  /** False when the product is sold only at the branches in branchIds. */
  isAvailableAtAllBranches: boolean;
  /** Outlets it's sold at; empty when sold at all of them. */
  branchIds: string[];
}

export interface ProductBarcodeDto {
  id: string;
  code: string;
  isPrimary: boolean;
}

export interface SetProductBarcodesRequest {
  barcodes: { code: string; isPrimary: boolean }[];
}

export interface CreateProductRequest {
  categoryId: string;
  unitId: string;
  brandId?: string | null;
  taxRateId?: string | null;
  sku?: string | null;
  name: string;
  description: string | null;
  barcode: string | null;
  basePriceAmount: number;
  basePriceCurrency: string;
  costPriceAmount?: number | null;
  costPriceCurrency?: string | null;
  type?: ProductType;
  imageUrl?: string | null;
  hsnCode?: string | null;
  reorderPoint?: number | null;
  weight?: number | null;
  isTaxable?: boolean;
  isSold?: boolean;
  isPurchased?: boolean;
  isStockTracked: boolean;
  mergeItem?: boolean;
  allowNegativeStock?: boolean;
  printOnKot1?: boolean;
  printOnKot2?: boolean;
  /** False restricts the product to the listed outlets. */
  availableAtAllBranches: boolean;
  branchIds: string[];
}

export interface UpdateProductRequest extends CreateProductRequest {
  id: string;
}

// Tax --------------------------------------------------------------

export interface TaxRateDto {
  id: string;
  name: string;
  percentage: number;
  isCompound: boolean;
  isDefault: boolean;
  isActive: boolean;
}

export interface CreateTaxRateRequest {
  name: string;
  percentage: number;
  isCompound: boolean;
  isDefault: boolean;
}

export interface UpdateTaxRateRequest extends CreateTaxRateRequest {
  id: string;
}

// Brands -----------------------------------------------------------

export interface BrandDto {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  isActive: boolean;
}

export interface CreateBrandRequest {
  name: string;
  description: string | null;
  imageUrl: string | null;
}

export interface UpdateBrandRequest extends CreateBrandRequest {
  id: string;
}

// Customers / Contacts --------------------------------------------

export enum ContactType {
  Customer = 0,
  Supplier = 1,
  Both = 2,
  WalkIn = 3
}

export enum Gender {
  Male = 0,
  Female = 1,
  Other = 2
}

export interface AddressDto {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
}

export interface CustomerDto {
  id: string;
  type: ContactType;
  typeName: string;
  fullName: string;
  supplierBusinessName: string | null;
  phone: string | null;
  email: string | null;
  taxNumber: string | null;
  notes: string | null;
  openingBalanceAmount: number;
  openingBalanceCurrency: string;
  currentBalanceAmount: number;
  currentBalanceCurrency: string;
  creditLimitAmount: number | null;
  creditLimitCurrency: string | null;
  billingAddress: AddressDto;
  shippingAddress: AddressDto;
  customerGroupId: string | null;
  dateOfBirth: string | null;
  gender: Gender | null;
  genderName: string | null;
  totalRewardPoints: number;
  totalRewardPointsUsed: number;
  totalRewardPointsExpired: number;
  isActive: boolean;
  createdAt: string;
}

export interface CreateCustomerRequest {
  fullName: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  type?: ContactType;
  supplierBusinessName?: string | null;
  taxNumber?: string | null;
  openingBalanceAmount?: number;
  openingBalanceCurrency?: string;
  creditLimitAmount?: number | null;
  creditLimitCurrency?: string | null;
  billingAddress?: AddressDto | null;
  shippingAddress?: AddressDto | null;
  customerGroupId?: string | null;
  dateOfBirth?: string | null;
  gender?: Gender | null;
}

export interface UpdateCustomerRequest extends CreateCustomerRequest {
  id: string;
}

export interface LoyaltyPointsRequest {
  points: number;
}

// Customer Groups --------------------------------------------------

export interface CustomerGroupDto {
  id: string;
  name: string;
  discountPercent: number;
  description: string | null;
  isActive: boolean;
}

export interface CreateCustomerGroupRequest {
  name: string;
  discountPercent: number;
  description: string | null;
}

export interface UpdateCustomerGroupRequest extends CreateCustomerGroupRequest {
  id: string;
}

// Pricing ----------------------------------------------------------

export enum DaysOfWeekFlags {
  None      = 0,
  Sunday    = 1,
  Monday    = 2,
  Tuesday   = 4,
  Wednesday = 8,
  Thursday  = 16,
  Friday    = 32,
  Saturday  = 64,
  All       = 127
}

export interface PriceRuleDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  branchId: string | null;
  branchName: string | null;
  name: string;
  startTime: string | null;
  endTime: string | null;
  daysOfWeek: number;
  overridePriceAmount: number;
  overridePriceCurrency: string;
  priority: number;
  isActive: boolean;
  /** Dine-in 0, takeaway 1, delivery 2; null = every order type. */
  orderType: number | null;
}

export interface CreatePriceRuleRequest {
  productId: string;
  branchId: string | null;
  name: string;
  startTime: string | null;
  endTime: string | null;
  daysOfWeek: number;
  overridePriceAmount: number;
  overridePriceCurrency: string;
  priority: number;
  orderType: number | null;
}

export interface UpdatePriceRuleRequest extends Omit<CreatePriceRuleRequest, 'productId'> {
  id: string;
}

export interface ResolvedPriceDto {
  amount: number;
  currency: string;
  appliedRuleId: string | null;
  appliedRuleName: string | null;
}

// Mix & Match Groups ----------------------------------------------

export enum MixMatchType {
  DiscountAmount = 0,
  PercentDiscount = 1,
  FixedPrice = 2
}

export interface MixMatchGroupDto {
  id: string;
  name: string;
  type: MixMatchType;
  typeName: string;
  quantity: number;
  discountValue: number;
  startDate: string | null;
  endDate: string | null;
  daysOfWeek: number;
  startTime: string | null;
  endTime: string | null;
  priority: number;
  stackable: boolean;
  productCount: number;
  isActive: boolean;
}

export interface MixMatchProductDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  costPriceAmount: number | null;
  retailPriceAmount: number;
  currency: string;
  netMarginPercent: number | null;
}

export interface MixMatchGroupDetailDto {
  id: string;
  name: string;
  type: MixMatchType;
  typeName: string;
  quantity: number;
  discountValue: number;
  startDate: string | null;
  endDate: string | null;
  daysOfWeek: number;
  startTime: string | null;
  endTime: string | null;
  priority: number;
  stackable: boolean;
  isActive: boolean;
  products: MixMatchProductDto[];
}

export interface CreateMixMatchGroupRequest {
  name: string;
  type: MixMatchType;
  quantity: number;
  discountValue: number;
  startDate: string | null;
  endDate: string | null;
  daysOfWeek: number;
  startTime: string | null;
  endTime: string | null;
  priority: number;
  stackable: boolean;
  productIds: string[];
}

export interface UpdateMixMatchGroupRequest extends CreateMixMatchGroupRequest {
  id: string;
}

// Restaurant: Floor Plans + Tables --------------------------------

export enum TableStatus {
  Available = 0,
  Occupied = 1,
  Reserved = 2,
  OutOfService = 3
}

export interface FloorPlanDto {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  displayOrder: number;
  tableCount: number;
  isActive: boolean;
}

export interface CreateFloorPlanRequest {
  branchId: string;
  name: string;
  displayOrder: number;
}

export interface UpdateFloorPlanRequest {
  id: string;
  name: string;
  displayOrder: number;
}

export interface TableDto {
  id: string;
  floorPlanId: string;
  floorPlanName: string;
  branchId: string;
  branchName: string;
  code: string;
  capacity: number;
  status: TableStatus;
  statusName: string;
  isActive: boolean;
}

export interface CreateTableRequest {
  floorPlanId: string;
  code: string;
  capacity: number;
}

export interface UpdateTableRequest {
  id: string;
  floorPlanId: string;
  code: string;
  capacity: number;
}

// Orders + POS -----------------------------------------------------

export enum OrderType { DineIn = 0, Takeaway = 1, Delivery = 2 }
export enum OrderStatus { Open = 0, Closed = 1, Voided = 2 }
export enum PaymentMethod { Cash = 0, Card = 1, BankTransfer = 2, Wallet = 3 }

export interface OrderLineModifierDto {
  id: string;
  modifierId: string;
  name: string;
  priceAdjustmentAmount: number;
}

export interface OrderLineDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  quantity: number;
  unitPriceAmount: number;
  currency: string;
  notes: string | null;
  subtotal: number;
  taxRateId: string | null;
  taxRatePercentage: number;
  taxAmount: number;
  lineGrandTotal: number;
  modifiers: OrderLineModifierDto[];
  /** How many the kitchen has already been sent; differs from quantity when something is waiting to go. */
  kitchenSentQuantity?: number;
}

export interface KotLineDto {
  /** Negative: the kitchen must take that many off. */
  quantity: number;
  productName: string;
  modifiers: string[];
  notes: string | null;
}

export interface KotSlipDto {
  station: number;
  name: string;
  lines: KotLineDto[];
  /** The station's printer, or null when it has none. */
  printerName?: string | null;
  stationId?: string | null;
}

export interface KotDto {
  orderId: string;
  orderNumber: string | null;
  typeName: string;
  tableCode: string | null;
  customerName: string | null;
  serviceStaffName: string | null;
  orderNotes: string | null;
  printedAt: string;
  isReprint: boolean;
  slips: KotSlipDto[];
}

export interface PaymentDto {
  id: string;
  method: PaymentMethod;
  methodName: string;
  amount: number;
  currency: string;
  reference: string | null;
  paidAt: string;
}

export interface OrderDto {
  id: string;
  orderNumber: string | null;
  branchId: string;
  branchName: string;
  tableId: string | null;
  tableCode: string | null;
  customerId: string | null;
  customerName: string | null;
  type: OrderType;
  typeName: string;
  status: OrderStatus;
  statusName: string;
  currency: string;
  notes: string | null;
  openedAt: string;
  closedAt: string | null;
  subtotalAmount: number;
  taxAmount: number;
  discountAmount: number;
  promotionDiscountAmount: number;
  grandTotalAmount: number;
  paidTotal: number;
  balance: number;
  /** True when the ticket closed with money owing, charged to the customer's account. */
  isCreditSale: boolean;
  rewardPointsEarned: number;
  rewardPointsRedeemed: number;
  rewardPointsRedeemedAmount: number;
  lines: OrderLineDto[];
  payments: PaymentDto[];
  promotions: OrderPromotionDto[];
  /** Set while the ticket is deliberately held at the till; null on one that's merely open. */
  heldAt: string | null;
  holdNote: string | null;
  /** Who served the order — not necessarily who rang it up. */
  serviceStaffId: string | null;
  serviceStaffName: string | null;
  /** Where a delivery order is going; null until an address is recorded. */
  delivery: OrderDeliveryDto | null;
  /** The kitchen is owed a slip no till has printed yet (an item taken off after it was sent…). */
  kitchenSlipPending?: boolean;
}

export interface OrderDeliveryDto {
  id: string;
  address: string;
  contactName: string | null;
  contactPhone: string | null;
  notes: string | null;
  status: DeliveryStatus;
  statusName: string;
  riderName: string | null;
}

/** Someone who can be put down as having served an order. */
export interface ServiceStaffDto {
  id: string;
  fullName: string;
  roles: string[];
}

export interface OrderPromotionDto {
  id: string;
  sourceGroupId: string;
  name: string;
  description: string | null;
  amount: number;
}

export interface OrderSummaryDto {
  id: string;
  orderNumber: string | null;
  branchId: string;
  branchName: string;
  tableCode: string | null;
  customerName: string | null;
  type: OrderType;
  typeName: string;
  status: OrderStatus;
  statusName: string;
  currency: string;
  lineCount: number;
  subtotalAmount: number;
  taxAmount: number;
  discountAmount: number;
  grandTotalAmount: number;
  balance: number;
  openedAt: string;
  closedAt: string | null;
  heldAt: string | null;
  holdNote: string | null;
  serviceStaffName: string | null;
}

export interface OpenOrderRequest {
  branchId: string;
  tableId: string | null;
  customerId: string | null;
  type: OrderType;
  notes: string | null;
  /** Allow a second open ticket on a table that already has one. */
  shareTable?: boolean;
}

export interface AddOrderLineRequest {
  productId: string;
  quantity: number;
  notes: string | null;
  modifierIds: string[];
}

export interface AddPaymentRequest {
  method: PaymentMethod;
  amount: number;
  reference: string | null;
}

// Kitchen ----------------------------------------------------------

export enum KitchenTicketStatus { Pending = 0, Preparing = 1, Ready = 2, Served = 3 }

export interface KitchenTicketLineDto {
  productName: string;
  quantity: number;
  notes: string | null;
  kitchenStationId: string | null;
  kitchenStationName: string | null;
  modifiers: string[];
}

export interface KitchenTicketDto {
  id: string;
  orderId: string;
  orderNumber: string | null;
  branchId: string;
  branchName: string;
  tableCode: string | null;
  orderType: OrderType;
  orderTypeName: string;
  status: KitchenTicketStatus;
  statusName: string;
  openedAt: string;
  readyAt: string | null;
  servedAt: string | null;
  minutesOpen: number;
  involvedStationIds: string[];
  bumpedStationIds: string[];
  lines: KitchenTicketLineDto[];
  /** Which send of the order this is: 1 = first, 2+ = added later. */
  sequence: number;
  /** Every line is a removal: the kitchen is being told to stop. */
  isCancellation: boolean;
}

// Cash Registers / Shifts -----------------------------------------

export enum ShiftStatus { Open = 0, Closed = 1 }

export enum ShiftMovementType {
  Sale = 0,
  Refund = 1,
  PaidOut = 2,
  CashIn = 3,
  CashOut = 4
}

export interface CashRegisterDto {
  id: string;
  branchId: string;
  branchName: string;
  code: string;
  name: string;
  isActive: boolean;
  activeShiftId: string | null;
}

export interface CreateCashRegisterRequest {
  branchId: string;
  code: string;
  name: string;
}

export interface UpdateCashRegisterRequest {
  id: string;
  code: string;
  name: string;
}

export interface CashRegisterShiftMovementDto {
  id: string;
  type: ShiftMovementType;
  typeName: string;
  amount: number;
  sourceId: string | null;
  reference: string | null;
  notes: string | null;
  createdAt: string;
}

export interface CashRegisterShiftDto {
  id: string;
  cashRegisterId: string;
  cashRegisterCode: string;
  cashRegisterName: string;
  branchId: string;
  branchName: string;
  openedByUserId: string;
  openedByUserName: string;
  openedAt: string;
  openingAmount: number;
  currency: string;
  closedByUserId: string | null;
  closedByUserName: string | null;
  closedAt: string | null;
  declaredClosingAmount: number | null;
  expectedClosingAmount: number | null;
  overShortAmount: number | null;
  notes: string | null;
  status: ShiftStatus;
  statusName: string;
  saleTotal: number;
  refundTotal: number;
  paidOutTotal: number;
  cashInTotal: number;
  cashOutTotal: number;
  movements: CashRegisterShiftMovementDto[];
  /** The shift's cash sales split by dine-in / takeaway / delivery. */
  salesByOrderType: ShiftOrderTypeRow[] | null;
  nonCashTakings?: { method: number; methodName: string; paymentCount: number; taken: number; refunded: number }[] | null;
}

export interface ShiftOrderTypeRow {
  type: number;
  typeName: string;
  orderCount: number;
  amount: number;
}

export interface CashRegisterShiftSummaryDto {
  id: string;
  cashRegisterId: string;
  cashRegisterCode: string;
  openedByUserName: string;
  openedAt: string;
  closedAt: string | null;
  openingAmount: number;
  declaredClosingAmount: number | null;
  overShortAmount: number | null;
  status: ShiftStatus;
  statusName: string;
}

export interface OpenShiftRequest {
  cashRegisterId: string;
  openingAmount: number;
  currency: string;
}

export interface CloseShiftRequest {
  declaredClosingAmount: number;
  notes: string | null;
}

export interface AddShiftMovementRequest {
  type: ShiftMovementType;
  amount: number;
  reference: string | null;
  notes: string | null;
}

// Refunds ----------------------------------------------------------

export interface RefundLineDto {
  id: string;
  orderLineId: string;
  productId: string;
  productName: string;
  quantity: number;
  restock: boolean;
}

export interface RefundDto {
  id: string;
  orderId: string;
  orderNumber: string | null;
  branchId: string;
  refundedByUserId: string;
  refundedByUserName: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  methodName: string;
  reason: string | null;
  refundedAt: string;
  lines: RefundLineDto[];
  /** The part taken off the customer's account instead of paid back. */
  accountAmount?: number;
}

export interface RefundLineInput {
  orderLineId: string;
  quantity: number;
  restock: boolean;
}

export interface RefundOrderRequest {
  amount: number;
  method: PaymentMethod;
  reason: string | null;
  lines: RefundLineInput[] | null;
}

// Expenses ---------------------------------------------------------

export interface ExpenseDto {
  id: string;
  branchId: string;
  branchName: string;
  expenseAccountId: string;
  expenseAccountCode: string;
  expenseAccountName: string;
  reference: string;
  description: string | null;
  amount: number;
  currency: string;
  method: PaymentMethod;
  methodName: string;
  occurredAt: string;
  createdByUserId: string;
  createdByUserName: string;
}

export interface CreateExpenseRequest {
  branchId: string;
  expenseAccountId: string;
  reference: string;
  description: string | null;
  amount: number;
  currency: string;
  method: PaymentMethod;
  occurredAt: string | null;
}

// Recipe v2 extras -------------------------------------------------

export interface RecipeStepDto {
  id: string;
  stepNumber: number;
  instruction: string;
  durationMinutes: number | null;
}

export interface RecipeStepInput {
  stepNumber: number;
  instruction: string;
  durationMinutes: number | null;
}

// Waste log --------------------------------------------------------

export enum WasteReason {
  Spoilage = 0,
  Breakage = 1,
  Theft = 2,
  PrepError = 3,
  Other = 99
}

export interface WasteLogDto {
  id: string;
  branchId: string;
  branchName: string;
  productId: string;
  sku: string;
  productName: string;
  unitId: string;
  unitCode: string;
  quantity: number;
  quantityInProductUnit: number;
  productUnitCode: string;
  reason: WasteReason;
  reasonName: string;
  notes: string | null;
  createdByUserId: string;
  occurredAt: string;
}

export interface LogWasteRequest {
  branchId: string;
  productId: string;
  unitId: string;
  quantity: number;
  reason: WasteReason;
  notes: string | null;
  occurredAt: string | null;
}

// Purchase Orders --------------------------------------------------

export enum PurchaseOrderStatus {
  Draft = 0,
  Sent = 1,
  PartialReceived = 2,
  Closed = 3,
  Cancelled = 4
}

export enum SupplierBillStatus {
  Open = 0,
  PartiallyPaid = 1,
  Paid = 2,
  Cancelled = 3
}

export enum SupplierBillPaymentMethod {
  Cash = 0,
  Card = 1,
  BankTransfer = 2,
  Wallet = 3
}

export interface PurchaseOrderLineDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  unitId: string;
  unitCode: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unitCost: number;
  lineTotal: number;
  notes: string | null;
}

export interface PurchaseOrderDto {
  id: string;
  branchId: string;
  branchName: string;
  supplierId: string;
  supplierName: string;
  number: string;
  status: PurchaseOrderStatus;
  statusName: string;
  expectedDate: string | null;
  currency: string;
  notes: string | null;
  subtotalAmount: number;
  taxAmount: number;
  grandTotalAmount: number;
  createdAt: string;
  sentAt: string | null;
  closedAt: string | null;
  lines: PurchaseOrderLineDto[];
}

export interface PurchaseOrderSummaryDto {
  id: string;
  number: string;
  supplierName: string;
  status: PurchaseOrderStatus;
  statusName: string;
  expectedDate: string | null;
  grandTotalAmount: number;
  currency: string;
  createdAt: string;
}

export interface PurchaseOrderLineInput {
  productId: string;
  unitId: string;
  orderedQuantity: number;
  unitCost: number;
  notes: string | null;
  /** New shelf price to publish for this product when the purchase is received. */
  newSellingPrice: number | null;
}

/** How much of the purchase lifecycle to run when recording it. */
export enum PurchaseRecordMode {
  /** Raise the order only — goods arrive later. */
  Ordered = 0,
  /** Goods are already here: receive in full and raise the bill in one step. */
  Received = 1
}

export interface RecordPurchaseRequest {
  branchId: string;
  supplierId: string;
  expectedDate: string | null;
  currency: string;
  notes: string | null;
  lines: PurchaseOrderLineInput[];
  mode: PurchaseRecordMode;
  supplierBillReference: string | null;
  billDate: string | null;
  dueDate: string | null;
  payNowAmount: number | null;
  payMethod: ContactPaymentMethod | null;
  payReference: string | null;
}

export interface CreatePurchaseOrderRequest {
  branchId: string;
  supplierId: string;
  expectedDate: string | null;
  currency: string;
  notes: string | null;
  lines: PurchaseOrderLineInput[];
}

export interface ReceiveLineInput {
  lineId: string;
  quantity: number;
}

export interface ReceivePurchaseOrderRequest {
  supplierBillReference: string | null;
  billDate: string | null;
  dueDate: string | null;
  lines: ReceiveLineInput[];
}

export enum BillMatchStatus {
  NotMatched = 0,
  Matched = 1,
  OverBilled = 2,
  UnderBilled = 3,
  Disputed = 4
}

export interface SupplierBillDto {
  id: string;
  supplierId: string;
  supplierName: string;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  number: string;
  supplierBillReference: string | null;
  billDate: string;
  dueDate: string | null;
  amount: number;
  paidAmount: number;
  outstanding: number;
  currency: string;
  status: SupplierBillStatus;
  statusName: string;
  matchStatus: BillMatchStatus;
  matchStatusName: string;
  expectedAmount: number | null;
  discrepancyAmount: number | null;
  discrepancyReason: string | null;
  matchedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface UpdateSupplierBillRequest {
  amount: number;
  supplierBillReference: string | null;
  billDate: string;
  dueDate: string | null;
  notes: string | null;
}

// Stock transfer ---------------------------------------------------

export interface TransferStockRequest {
  fromBranchId: string;
  toBranchId: string;
  productId: string;
  unitId: string;
  quantity: number;
  reference: string | null;
  notes: string | null;
  occurredAt: string | null;
}

export interface StockTransferResultDto {
  transferOutId: string;
  transferInId: string;
  quantityInProductUnit: number;
  productUnitCode: string;
}

// Reports ----------------------------------------------------------

export interface SalesByDayRow {
  day: string;
  orderCount: number;
  subtotal: number;
  tax: number;
  discount: number;
  grand: number;
  /** When the first and last sale of the day were closed. */
  firstSaleAt?: string | null;
  lastSaleAt?: string | null;
}

export interface SalesSummaryDto {
  from: string;
  to: string;
  orderCount: number;
  subtotalTotal: number;
  taxTotal: number;
  discountTotal: number;
  grandTotal: number;
  refundTotal: number;
  netRevenue: number;
  byDay: SalesByDayRow[];
}

export interface TopProductRow {
  productId: string;
  sku: string;
  name: string;
  quantitySold: number;
  revenue: number;
}

export interface StockValuationRow {
  branchId: string;
  branchName: string;
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  unitCost: number | null;
  value: number | null;
}

export interface StockValuationDto {
  totalValue: number;
  rows: StockValuationRow[];
}

// Modifiers --------------------------------------------------------

export interface ModifierDto {
  id: string;
  name: string;
  priceAdjustmentAmount: number;
  priceAdjustmentCurrency: string;
  displayOrder: number;
  isDefault: boolean;
  /** Stock this choice uses up, if any; negative leaves something out of the recipe. */
  ingredientProductId?: string | null;
  ingredientQuantity?: number | null;
  ingredientUnitId?: string | null;
}

export interface ModifierGroupDto {
  id: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  isActive: boolean;
  modifiers: ModifierDto[];
}

export interface ModifierGroupSummaryDto {
  id: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  modifierCount: number;
  isActive: boolean;
}

export interface ModifierInput {
  name: string;
  priceAdjustmentAmount: number;
  priceAdjustmentCurrency: string;
  displayOrder: number;
  isDefault: boolean;
  /** Stock this choice uses up, if any; negative leaves something out of the recipe. */
  ingredientProductId?: string | null;
  ingredientQuantity?: number | null;
  ingredientUnitId?: string | null;
}

export interface CreateModifierGroupRequest {
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  modifiers: ModifierInput[];
}

export interface UpdateModifierGroupRequest extends CreateModifierGroupRequest {
  id: string;
}

export interface SetProductModifierGroupsRequest {
  modifierGroupIds: string[];
}

// Recipes ----------------------------------------------------------

export interface RecipeIngredientDto {
  id: string;
  ingredientProductId: string;
  ingredientProductSku: string;
  ingredientProductName: string;
  unitId: string;
  unitCode: string;
  quantity: number;
  yieldPercent: number;
  notes: string | null;
  /** Costing — recomputed server-side on every read from current ingredient prices. */
  quantityPerPortion: number;
  productUnitCode: string;
  unitCost: number;
  lineCost: number;
  priceMissing: boolean;
}

export interface RecipeDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  notes: string | null;
  batchYield: number;
  isActive: boolean;
  ingredients: RecipeIngredientDto[];
  steps: RecipeStepDto[];
  costPerPortion: number;
  sellingPrice: number;
  currency: string;
  /** False when an ingredient has no price, so the cost is understated. */
  costComplete: boolean;
}

export interface RecipeSummaryDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  ingredientCount: number;
  isActive: boolean;
  costPerPortion: number;
  sellingPrice: number;
  currency: string;
  costComplete: boolean;
}

export interface RecipeIngredientInput {
  ingredientProductId: string;
  unitId: string;
  quantity: number;
  yieldPercent?: number;
  notes: string | null;
}

export interface CreateRecipeRequest {
  productId: string;
  notes: string | null;
  batchYield: number;
  ingredients: RecipeIngredientInput[];
  steps: RecipeStepInput[] | null;
}

export interface UpdateRecipeRequest {
  id: string;
  notes: string | null;
  batchYield: number;
  ingredients: RecipeIngredientInput[];
  steps: RecipeStepInput[] | null;
}

// Inventory --------------------------------------------------------

export enum StockMovementType {
  Purchase = 0,
  Adjustment = 1,
  Wastage = 2,
  Sale = 3,
  TransferIn = 4,
  TransferOut = 5,
  SaleReturn = 6,
  PurchaseReturn = 7
}

export interface StockBalanceDto {
  id: string;
  branchId: string;
  branchName: string;
  productId: string;
  productSku: string;
  productName: string;
  productUnitCode: string;
  quantity: number;
  lastMovementAt: string;
  /** Primary barcode; shown in the SKU column when the product has no SKU. */
  productBarcode: string | null;
}

export interface StockMovementDto {
  id: string;
  branchId: string;
  branchName: string;
  productId: string;
  productSku: string;
  productName: string;
  type: StockMovementType;
  typeName: string;
  unitId: string;
  unitCode: string;
  quantity: number;
  quantityInProductUnit: number;
  productUnitCode: string;
  reference: string | null;
  notes: string | null;
  occurredAt: string;
  createdBy: string | null;
}

export interface RecordStockMovementRequest {
  branchId: string;
  productId: string;
  unitId: string;
  type: StockMovementType;
  quantity: number;
  reference: string | null;
  notes: string | null;
  occurredAt: string | null;
}

// =====================================================================================
// Contact payments — money paid to a supplier or collected from a customer, recorded
// once against the contact and spread over their open documents.
// =====================================================================================

export enum ContactPaymentDirection { Out = 0, In = 1 }
export enum ContactPaymentMethod { Cash = 0, Card = 1, BankTransfer = 2, Wallet = 3, Cheque = 4 }

export interface PayableBillDto {
  billId: string;
  number: string;
  supplierBillReference: string | null;
  billDate: string;
  dueDate: string | null;
  amount: number;
  paidAmount: number;
  outstanding: number;
  currency: string;
  isOverdue: boolean;
}

export interface SupplierPayableDto {
  supplierId: string;
  supplierName: string;
  currency: string;
  openingBalance: number;
  billsOutstanding: number;
  totalPayable: number;
  bills: PayableBillDto[];
  /** Paid or returned to them and not yet set against a bill. */
  credit?: number;
}

export interface SupplierBalanceRowDto {
  supplierId: string;
  supplierName: string;
  phone: string | null;
  currency: string;
  openingBalance: number;
  billsOutstanding: number;
  totalPayable: number;
  openBillCount: number;
  overdueBillCount: number;
}

export interface CustomerBalanceRowDto {
  customerId: string;
  customerName: string;
  phone: string | null;
  currency: string;
  openingBalance: number;
  received: number;
  totalReceivable: number;
}

export interface CreditSaleDto {
  orderId: string;
  orderNumber: string | null;
  closedAt: string;
  total: number;
  paid: number;
  outstanding: number;
  /** Goods returned and taken off the account. */
  returned?: number;
}

export interface CustomerReceivableDto {
  customerId: string;
  customerName: string;
  phone: string | null;
  currency: string;
  openingBalance: number;
  received: number;
  totalReceivable: number;
  creditLimit: number | null;
  /** Unpaid balance across credit sales. */
  creditSalesOutstanding: number;
  /** The credit sales making that up, newest first. */
  creditSales: CreditSaleDto[];
}

export interface PaymentAllocationDto {
  billId: string;
  billNumber: string;
  amount: number;
}

export interface ContactPaymentDto {
  id: string;
  contactId: string;
  contactName: string;
  direction: ContactPaymentDirection;
  directionName: string;
  number: string;
  amount: number;
  currency: string;
  allocatedAmount: number;
  unallocatedAmount: number;
  method: ContactPaymentMethod;
  methodName: string;
  reference: string | null;
  paidOn: string;
  notes: string | null;
  createdAt: string;
  allocations: PaymentAllocationDto[];
}

export interface SupplierPaymentAllocationInput {
  billId: string;
  amount: number;
}

export interface RecordSupplierPaymentRequest {
  supplierId: string;
  amount: number;
  method: ContactPaymentMethod;
  reference: string | null;
  paidOn: string | null;
  notes: string | null;
  allocations: SupplierPaymentAllocationInput[] | null;
}

export interface RecordCustomerReceiptRequest {
  customerId: string;
  amount: number;
  method: ContactPaymentMethod;
  reference: string | null;
  paidOn: string | null;
  notes: string | null;
}


export interface StockHistoryRowDto {
  id: string;
  branchId: string;
  branchName: string;
  type: StockMovementType;
  typeName: string;
  /** Signed change in the product's own unit. */
  quantityChange: number;
  /** Stock level after this movement. */
  newQuantity: number;
  occurredAt: string;
  reference: string | null;
  /** Customer on a sale/return, supplier on a receipt; null for internal moves. */
  contactName: string | null;
  notes: string | null;
}

export interface ProductStockHistoryDto {
  productId: string;
  productName: string;
  productSku: string;
  unitCode: string;
  branchId: string | null;
  branchName: string;
  totalPurchased: number;
  totalTransferredIn: number;
  totalSaleReturned: number;
  totalAdjustedIn: number;
  totalSold: number;
  totalWasted: number;
  totalTransferredOut: number;
  totalPurchaseReturned: number;
  totalAdjustedOut: number;
  /** Live balance, not a sum of the rows. */
  currentStock: number;
  rows: StockHistoryRowDto[];
}

// ---------------------------------------------------------------- purchase returns

export interface PurchaseReturnLineDto {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  unitId: string;
  unitCode: string;
  quantity: number;
  quantityInProductUnit: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseReturnDto {
  id: string;
  number: string;
  branchId: string;
  branchName: string;
  supplierId: string;
  supplierName: string;
  purchaseOrderId: string | null;
  returnedOn: string;
  currency: string;
  reference: string | null;
  reason: string | null;
  totalAmount: number;
  /** Value absorbed by the supplier's open bills. */
  allocatedAmount: number;
  /** Credit the supplier still owes that no open bill could absorb. */
  unallocatedAmount: number;
  lines: PurchaseReturnLineDto[];
}

export interface PurchaseReturnListItemDto {
  id: string;
  number: string;
  branchId: string;
  branchName: string;
  supplierId: string;
  supplierName: string;
  returnedOn: string;
  currency: string;
  reference: string | null;
  reason: string | null;
  totalAmount: number;
  unallocatedAmount: number;
  lineCount: number;
}

export interface PurchaseReturnLineInput {
  productId: string;
  unitId: string;
  quantity: number;
  unitCost: number;
}

export interface RecordPurchaseReturnRequest {
  branchId: string;
  supplierId: string;
  purchaseOrderId: string | null;
  returnedOn: string | null;
  reference: string | null;
  reason: string | null;
  lines: PurchaseReturnLineInput[];
}

// ---- Low stock ----

export interface LowStockRowDto {
  branchId: string;
  branchName: string;
  productId: string;
  productSku: string;
  productName: string;
  productUnitCode: string;
  quantity: number;
  reorderPoint: number;
  /** How far below the reorder point — the least to buy to get back to it. */
  shortfall: number;
  /** Nothing left to sell, as opposed to merely running low. */
  isOutOfStock: boolean;
}

// ---- Service staff report ----

export interface ServiceStaffRow {
  staffId: string | null;
  staffName: string;
  orderCount: number;
  subtotal: number;
  grand: number;
  averageOrder: number;
}

// ---- Quotations ----

export enum QuotationStatus { Open = 0, Converted = 1, Cancelled = 2 }

export interface QuotationLineDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  taxRatePercentage: number;
  lineSubtotal: number;
  taxAmount: number;
  lineGrandTotal: number;
  notes: string | null;
}

export interface QuotationDto {
  id: string;
  number: string;
  branchId: string;
  branchName: string;
  customerId: string | null;
  customerName: string | null;
  status: QuotationStatus;
  statusName: string;
  /** Open but past its validity date; must be re-dated before it can convert. */
  isExpired: boolean;
  currency: string;
  /** yyyy-MM-dd */
  validUntil: string | null;
  notes: string | null;
  subtotalAmount: number;
  taxAmount: number;
  discountAmount: number;
  grandTotalAmount: number;
  convertedOrderId: string | null;
  convertedOrderNumber: string | null;
  createdAt: string;
  lines: QuotationLineDto[];
}

export interface QuotationSummaryDto {
  id: string;
  number: string;
  branchId: string;
  branchName: string;
  customerName: string | null;
  status: QuotationStatus;
  statusName: string;
  isExpired: boolean;
  currency: string;
  validUntil: string | null;
  lineCount: number;
  grandTotalAmount: number;
  convertedOrderId: string | null;
  createdAt: string;
}

export interface QuotationLineInput {
  productId: string;
  quantity: number;
  /** The price offered. Null quotes the product's current price at the branch. */
  unitPrice: number | null;
  notes: string | null;
}

export interface SaveQuotationRequest {
  customerId: string | null;
  validUntil: string | null;
  notes: string | null;
  discountAmount: number;
  lines: QuotationLineInput[];
}

export interface QuotationConversionDto {
  quotationId: string;
  orderId: string;
  orderNumber: string | null;
}

// ---- Reservations ----

export enum ReservationStatus { Booked = 0, Seated = 1, Completed = 2, Cancelled = 3, NoShow = 4 }

export interface ReservationDto {
  id: string;
  branchId: string;
  /** Null while the booking is taken but no table has been chosen. */
  tableId: string | null;
  tableCode: string | null;
  customerId: string | null;
  guestName: string;
  phone: string | null;
  partySize: number;
  reservedFor: string;
  durationMinutes: number;
  endsAt: string;
  status: ReservationStatus;
  statusName: string;
  notes: string | null;
  seatedAt: string | null;
}

export interface SaveReservationRequest {
  tableId: string | null;
  customerId: string | null;
  guestName: string;
  phone: string | null;
  partySize: number;
  /** ISO instant. */
  reservedFor: string;
  durationMinutes: number | null;
  notes: string | null;
}

export interface SalesByTableRow {
  tableId: string;
  tableCode: string;
  capacity: number;
  orderCount: number;
  grand: number;
  averageOrder: number;
}

export interface MenuEngineeringRow {
  productId: string;
  sku: string;
  name: string;
  quantitySold: number;
  revenue: number;
  mixPercent: number;
  unitCost: number | null;
  unitMargin: number | null;
  totalMargin: number | null;
  /** Star, Plowhorse, Puzzle, Dog or "No cost". */
  class: string;
}

export interface MenuEngineeringDto {
  from: string;
  to: string;
  popularityThresholdPercent: number;
  averageUnitMargin: number;
  rows: MenuEngineeringRow[];
}

export enum DeliveryStatus { Pending = 0, Assigned = 1, OutForDelivery = 2, Delivered = 3, Failed = 4 }

export interface DeliveryDto {
  id: string;
  orderId: string;
  orderNumber: string | null;
  orderStatus: number;
  orderStatusName: string;
  branchId: string;
  customerName: string | null;
  address: string;
  contactName: string | null;
  contactPhone: string | null;
  notes: string | null;
  status: DeliveryStatus;
  statusName: string;
  riderId: string | null;
  riderName: string | null;
  currency: string;
  orderTotal: number;
  /** What the rider must collect at the door. */
  amountToCollect: number;
  orderedAt: string;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  failureReason: string | null;
}

export interface SetDeliveryRequest {
  address: string;
  contactName: string | null;
  contactPhone: string | null;
  notes: string | null;
}

// ---- Public menu / guest ordering ----

export interface PublicMenuItemDto {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
}

export interface PublicMenuCategoryDto {
  id: string | null;
  name: string;
  items: PublicMenuItemDto[];
}

export interface PublicMenuDto {
  branchId: string;
  businessName: string;
  branchName: string;
  phone: string | null;
  currency: string;
  tableCode: string | null;
  acceptsOrders: boolean;
  categories: PublicMenuCategoryDto[];
}

export interface GuestOrderRequest {
  tableCode: string | null;
  /** Takeaway 1 or delivery 2 when there is no table. */
  type: number;
  guestName: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  lines: { productId: string; quantity: number; notes: string | null }[];
}

export enum OnlineOrderRequestStatus { Pending = 0, Accepted = 1, Rejected = 2 }

export interface OnlineOrderReceiptDto {
  id: string;
  status: OnlineOrderRequestStatus;
  statusName: string;
  orderNumber: string | null;
  rejectionReason: string | null;
  estimatedTotal: number;
  currency: string;
}

export interface OnlineOrderRequestDto {
  id: string;
  branchId: string;
  tableCode: string | null;
  type: number;
  typeName: string;
  guestName: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  currency: string;
  estimatedTotal: number;
  status: OnlineOrderRequestStatus;
  statusName: string;
  orderId: string | null;
  orderNumber: string | null;
  rejectionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  lines: { productId: string; productName: string; quantity: number; unitPrice: number; notes: string | null }[];
}

export interface SupplierStatementRowDto {
  date: string | null;
  reference: string;
  kind: 'Opening' | 'Bill' | 'Payment' | 'Return';
  detail: string | null;
  /** Increases what we owe. */
  charge: number;
  /** Reduces it. */
  paid: number;
  balance: number;
}

export interface SupplierStatementDto {
  supplierId: string;
  currency: string;
  totalBilled: number;
  totalPaid: number;
  totalReturned: number;
  balance: number;
  rows: SupplierStatementRowDto[];
}
