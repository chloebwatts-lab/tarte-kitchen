-- Department ordering for the head chef (4 Dec 2026): how each supplier
-- takes orders, invoice-priced order items for suppliers with no order
-- form, and how each order was placed. Additive only.

ALTER TABLE "Supplier"
  ADD COLUMN "orderChannel" TEXT,
  ADD COLUMN "orderEmail" TEXT,
  ADD COLUMN "orderNote" TEXT;

ALTER TABLE "ApprovedSupplierItem"
  ADD COLUMN "priceSource" TEXT NOT NULL DEFAULT 'FORM',
  ADD COLUMN "priceDate" DATE,
  ADD COLUMN "invoiceKey" TEXT,
  ADD COLUMN "venues" "Venue"[] NOT NULL DEFAULT ARRAY[]::"Venue"[];

CREATE INDEX "ApprovedSupplierItem_supplierId_invoiceKey_idx" ON "ApprovedSupplierItem"("supplierId", "invoiceKey");

ALTER TABLE "PurchaseOrder" ADD COLUMN "placedVia" TEXT;

-- Ordering channels confirmed from the accounts@ mailbox on 4 Dec 2026
-- (order confirmations and platform notices). Every other supplier stays
-- null: the chef places those the usual way and marks them placed.
UPDATE "Supplier" SET "orderChannel" = 'FRESHO', "orderNote" = 'Order in the Fresho app'
  WHERE name IN ('Coastal Fresh', 'Marrow Meats', 'Ocean Made Seafood');
UPDATE "Supplier" SET "orderChannel" = 'ORDERMENTUM', "orderNote" = 'Order in the Ordermentum app'
  WHERE name IN ('Cheese Time', 'Pixel Bread', 'Pixel Bakehouse');
UPDATE "Supplier" SET "orderChannel" = 'EASYVEND', "orderNote" = 'Independent Dairy Co milk: order or change the standing order in the EasyVend app'
  WHERE name = 'EasyVend';
UPDATE "Supplier" SET "orderChannel" = 'PORTAL', "orderNote" = 'Order on the Eustralis web shop'
  WHERE name = 'Eustralis';
