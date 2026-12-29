/**
 * Shared TypeScript types for API requests and responses.
 *
 * Shapes are re-exported from the auto-generated `api.gen.ts`
 * (`npm run gen:types` against a running local backend regenerates it).
 */

import type { components } from './api.gen'

// Catalog — generated; do not edit shapes here.
export type CategoryResponse = components['schemas']['CategoryResponse']
export type CategoryWithProductCount = components['schemas']['CategoryWithProductCount']
export type CategoryCreate = components['schemas']['CategoryCreate']
export type CategoryUpdate = components['schemas']['CategoryUpdate']
// `CategoryTreeNode` is recursive. FastAPI 0.136+ no longer splits it into
// Input/Output variants (input and output shapes are identical), so it is a
// single `CategoryTreeNode` schema.
export type CategoryTreeNode = components['schemas']['CategoryTreeNode']
export type CategoryDeletePreview = components['schemas']['CategoryDeletePreview']
export type CategoryHeroResponse = components['schemas']['CategoryHeroResponse']
export type CategoryHeroAltUpdate = components['schemas']['CategoryHeroAltUpdate']
export type BulkReorderItem = components['schemas']['BulkReorderItem']
export type BulkReorderRequest = components['schemas']['BulkReorderRequest']
export type ProductResponse = components['schemas']['ProductResponse']
export type ProductWithCategory = components['schemas']['ProductWithCategory']
export type ProductCreate = components['schemas']['ProductCreate']
export type ProductUpdate = components['schemas']['ProductUpdate']
// Product images (R2 pipeline) — consumed by useProductImageQueries.
export type ProductImageResponse = components['schemas']['ProductImageResponse']
export type ProductImageUpdate = components['schemas']['ProductImageUpdate']
// Product CSV bulk-edit (CSV-BE3) — admin bulk-edit toolbar.
export type ProductBulkSet = components['schemas']['ProductBulkSet']
export type ProductBulkUpdate = components['schemas']['ProductBulkUpdate']
export type ProductBulkUpdateResult = components['schemas']['ProductBulkUpdateResult']
// OMNIBUS (Directive 98/6 Art. 6a) — see useProductLowest30d + ShopOmnibusPrice.
export type LowestPriceResponse = components['schemas']['LowestPriceResponse']
// Product options/variants (variants F1) — admin matrix editor + public PDP reads.
export type ProductOptionResponse = components['schemas']['ProductOptionResponse']
export type ProductOptionValueResponse = components['schemas']['ProductOptionValueResponse']
export type ProductVariantResponse = components['schemas']['ProductVariantResponse']
export type ProductVariantPublic = components['schemas']['ProductVariantPublic']
export type ProductVariantUpdate = components['schemas']['ProductVariantUpdate']
export type ProductOptionInput = components['schemas']['ProductOptionInput']
export type ProductOptionValueInput = components['schemas']['ProductOptionValueInput']
export type ProductVariantInput = components['schemas']['ProductVariantInput']
export type ProductOptionsMatrixUpdate = components['schemas']['ProductOptionsMatrixUpdate']
export type ProductOptionsMatrixResponse = components['schemas']['ProductOptionsMatrixResponse']
// Product tags (P2) — vocabulary chips on products + the storefront tag facet.
export type ProductTagChip = components['schemas']['ProductTagChip']
export type ProductTagResponse = components['schemas']['ProductTagResponse']
export type ProductTagCreate = components['schemas']['ProductTagCreate']
export type ProductTagUpdate = components['schemas']['ProductTagUpdate']
// Manual collections (P2) — admin CRUD/hero/membership + public storefront reads.
export type CollectionResponse = components['schemas']['CollectionResponse']
export type CollectionWithProductCount = components['schemas']['CollectionWithProductCount']
export type CollectionCreate = components['schemas']['CollectionCreate']
export type CollectionUpdate = components['schemas']['CollectionUpdate']
export type CollectionHeroResponse = components['schemas']['CollectionHeroResponse']
export type CollectionHeroAltUpdate = components['schemas']['CollectionHeroAltUpdate']
export type OrderStatus = components['schemas']['OrderStatus']
export type OrderListItem = components['schemas']['OrderListItem']
export type OrderListResponse = components['schemas']['OrderListResponse']
export type OrderResponse = components['schemas']['OrderResponse']
export type OrderWithUser = components['schemas']['OrderWithUser']
export type OrderItemResponse = components['schemas']['OrderItemResponse']
export type OrderCreate = components['schemas']['OrderCreate']
export type OrderUpdate = components['schemas']['OrderUpdate']
export type OrderEditRequest = components['schemas']['OrderEditRequest']
export type OrderEditLine = components['schemas']['OrderEditLine']
// Guest checkout — public account-less tracking view (`GET /orders/track/{token}`).
export type GuestOrderResponse = components['schemas']['GuestOrderResponse']
export type GuestOrderItem = components['schemas']['GuestOrderItem']

// Abandoned-cart recovery — authed saved-cart sync (`PUT /carts/mine`) +
// public token restore (`GET /carts/recover/{token}`).
export type SavedCartItemIn = components['schemas']['SavedCartItemIn']
export type SavedCartSyncRequest = components['schemas']['SavedCartSyncRequest']
export type RecoveredCartItem = components['schemas']['RecoveredCartItem']
export type RecoveredCartResponse = components['schemas']['RecoveredCartResponse']
export type RefundCreate = components['schemas']['RefundCreate']
export type RefundResponse = components['schemas']['RefundResponse']
// v2 per-line picker — RefundItemCreate (request) carries an `order_item_id` +
// `quantity`; RefundItemResponse (response) additionally denormalises
// `product_name` / `unit_price` / `line_subtotal` from the joined order_item row.
export type RefundItemCreate = components['schemas']['RefundItemCreate']
export type RefundItemResponse = components['schemas']['RefundItemResponse']
// `reason` literal mirrors the backend enum + DB CHECK (cross-checked at import
// time in `app/schemas/refund.py`); deriving it from RefundCreate keeps the
// six allowed values in lock-step here.
export type RefundReason = RefundCreate['reason']
export type CorrectiveInvoiceResponse = components['schemas']['CorrectiveInvoiceResponse']
// Returns/RMA v1 — customer return requests + admin returns workflow.
export type ReturnEligibilityLine = components['schemas']['ReturnEligibilityLine']
export type ReturnEligibilityResponse = components['schemas']['ReturnEligibilityResponse']
export type ReturnItemCreate = components['schemas']['ReturnItemCreate']
export type ReturnItemResponse = components['schemas']['ReturnItemResponse']
export type ReturnRequestCreate = components['schemas']['ReturnRequestCreate']
export type ReturnRequestResponse = components['schemas']['ReturnRequestResponse']
export type ReturnRequestListResponse = components['schemas']['ReturnRequestListResponse']
export type ReturnActionRequest = components['schemas']['ReturnActionRequest']
export type ReturnRefundRequest = components['schemas']['ReturnRefundRequest']
// `reason`/`status` literals mirror the backend enums + DB CHECKs (cross-checked
// at import time in `app/schemas/return_request.py`); deriving them from the
// generated shapes keeps the allowed values in lock-step here.
export type ReturnReason = ReturnItemCreate['reason']
export type ReturnStatus = ReturnRequestResponse['status']
export type CustomerListItem = components['schemas']['CustomerListItem']
export type CustomerListResponse = components['schemas']['CustomerListResponse']
export type CustomerDetail = components['schemas']['CustomerDetail']
export type CustomerOrderMetrics = components['schemas']['CustomerOrderMetrics']
export type CustomerAdminUpdate = components['schemas']['CustomerAdminUpdate']
export type ImpersonationResponse = components['schemas']['ImpersonationResponse']
export type ImpersonatedCustomer = components['schemas']['ImpersonatedCustomer']
export type CustomerNoteResponse = components['schemas']['CustomerNoteResponse']
export type CustomerNoteCreate = components['schemas']['CustomerNoteCreate']
export type CustomerNoteUpdate = components['schemas']['CustomerNoteUpdate']
export type TagChip = components['schemas']['TagChip']
export type TagResponse = components['schemas']['TagResponse']
export type TagCreate = components['schemas']['TagCreate']
export type TagUpdate = components['schemas']['TagUpdate']
export type CustomerTagAssign = components['schemas']['CustomerTagAssign']
export type InventoryListItem = components['schemas']['InventoryListItem']
export type InventoryListResponse = components['schemas']['InventoryListResponse']
export type InventoryMovementItem = components['schemas']['InventoryMovementItem']
export type InventoryMovementListResponse = components['schemas']['InventoryMovementListResponse']
export type StockAdjustRequest = components['schemas']['StockAdjustRequest']
export type StockLevelItem = components['schemas']['StockLevelItem']
export type RestockRequest = components['schemas']['RestockRequest']
export type TransferRequest = components['schemas']['TransferRequest']
export type TransferResponse = components['schemas']['TransferResponse']
export type WarehouseResponse = components['schemas']['WarehouseResponse']
export type WarehouseListResponse = components['schemas']['WarehouseListResponse']
export type WarehouseCreate = components['schemas']['WarehouseCreate']
export type WarehouseUpdate = components['schemas']['WarehouseUpdate']
export type ShippingZoneListItem = components['schemas']['ShippingZoneListItem']
export type ShippingZoneListResponse = components['schemas']['ShippingZoneListResponse']
export type ShippingZoneDetail = components['schemas']['ShippingZoneDetail']
export type ShippingZoneCreate = components['schemas']['ShippingZoneCreate']
export type ShippingZoneUpdate = components['schemas']['ShippingZoneUpdate']
export type ShippingMethodResponse = components['schemas']['ShippingMethodResponse']
export type ShippingMethodListResponse = components['schemas']['ShippingMethodListResponse']
export type ShippingMethodCreate = components['schemas']['ShippingMethodCreate']
export type ShippingMethodUpdate = components['schemas']['ShippingMethodUpdate']
export type ShippingRateListItem = components['schemas']['ShippingRateListItem']
export type ShippingRateListResponse = components['schemas']['ShippingRateListResponse']
export type ShippingRateResponse = components['schemas']['ShippingRateResponse']
export type ShippingRateCreate = components['schemas']['ShippingRateCreate']
export type ShippingRateUpdate = components['schemas']['ShippingRateUpdate']
export type ShippingRateTier = components['schemas']['ShippingRateTier']
export type ShippingRateWeightTier = components['schemas']['ShippingRateWeightTier']
export type ShippingQuoteMethod = components['schemas']['ShippingQuoteMethod']
export type ShippingQuoteResponse = components['schemas']['ShippingQuoteResponse']
export type TaxCategoryResponse = components['schemas']['TaxCategoryResponse']
export type TaxCategoryCreate = components['schemas']['TaxCategoryCreate']
export type TaxCategoryUpdate = components['schemas']['TaxCategoryUpdate']
export type TaxRateResponse = components['schemas']['TaxRateResponse']
export type TaxRateCreate = components['schemas']['TaxRateCreate']
export type TaxRateUpdate = components['schemas']['TaxRateUpdate']
export type TranslationFieldRow = components['schemas']['TranslationFieldRow']
export type TranslationResourceRow = components['schemas']['TranslationResourceRow']
export type TranslationResourceListResponse = components['schemas']['TranslationResourceListResponse']
export type TranslationResourceTypeSummary = components['schemas']['TranslationResourceTypeSummary']
export type TranslationResourceTypesResponse = components['schemas']['TranslationResourceTypesResponse']
export type TranslationUpdateRequest = components['schemas']['TranslationUpdateRequest']
export type AuditEventItem = components['schemas']['AuditEventItem']
export type AuditEventListResponse = components['schemas']['AuditEventListResponse']
export type ReviewResponse = components['schemas']['ReviewResponse']
export type ReviewCreate = components['schemas']['ReviewCreate']
export type ReviewUpdate = components['schemas']['ReviewUpdate']
export type ReviewModerate = components['schemas']['ReviewModerate']
export type ReviewVoteResponse = components['schemas']['ReviewVoteResponse']
export type MyVotesResponse = components['schemas']['MyVotesResponse']
export type ProductReviewSummary = components['schemas']['ProductReviewSummary']
export type PublicReviewListResponse = components['schemas']['PublicReviewListResponse']
export type AdminReviewListItem = components['schemas']['AdminReviewListItem']
export type AdminReviewListResponse = components['schemas']['AdminReviewListResponse']

// Dashboard-related types
export type DashboardKpis = components['schemas']['DashboardKpis']
export type EuTaxLiability = components['schemas']['EuTaxLiability']
export type SalesTrendPoint = components['schemas']['SalesTrendPoint']
export type TopProductItem = components['schemas']['TopProductItem']
export type LowStockItem = components['schemas']['LowStockItem']

// Search-related types
export type SearchResponse = components['schemas']['SearchResponse']
export type SearchResultItem = components['schemas']['SearchResultItem']
export type FacetBucket = components['schemas']['FacetBucket']
export type SuggestResponse = components['schemas']['SuggestResponse']
export type SuggestProductItem = components['schemas']['SuggestProductItem']
export type SuggestCategoryItem = components['schemas']['SuggestCategoryItem']

// Payment-related types
export type PayUCheckoutResponse = components['schemas']['PayUCheckoutResponse']
export type StripeCheckoutResponse = components['schemas']['StripeCheckoutResponse']
export type StripeConfigResponse = components['schemas']['StripeConfigResponse']
export type StripePaymentIntentResponse = components['schemas']['StripePaymentIntentResponse']

// Auth — generated. Call sites keep `TokenResponse` / `MessageResponse`;
// those names alias the OpenAPI `Token` and `GenericMessage` schemas.
// `UserResponse.effective_capabilities` is required on the generated schema
// (a computed expansion of the stored grants). The auth store still falls
// back to the raw `capabilities` array when a payload omits it.
export type UserResponse = components['schemas']['UserResponse']
export type TokenResponse = components['schemas']['Token']
export type MessageResponse = components['schemas']['GenericMessage']

// Error types
export interface ApiError {
  detail: string
}

// Generic API response wrapper
export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  /**
   * Raw error from `$fetch` (FetchError-like). Present only on failure.
   * Forms can pass this to `normalizeApiError()` to extract per-field errors
   * from FastAPI 422 responses.
   */
  raw?: unknown
}
