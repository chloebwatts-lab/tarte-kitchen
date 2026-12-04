-- Functions (Shawna, 2 Dec 2026): Georgia Rodney's functions app rebuilt in
-- Staff tools. Additive only: seventeen new fn_* tables, nothing else changes.

-- CreateTable
CREATE TABLE "fn_function" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "customerName" TEXT NOT NULL DEFAULT '',
    "customerEmail" TEXT NOT NULL DEFAULT '',
    "customerPhone" TEXT NOT NULL DEFAULT '',
    "eventType" TEXT NOT NULL DEFAULT '',
    "style" TEXT NOT NULL DEFAULT '',
    "venue" TEXT NOT NULL DEFAULT '',
    "space" TEXT NOT NULL DEFAULT '',
    "date" TEXT NOT NULL DEFAULT '',
    "arrive" TEXT NOT NULL DEFAULT '',
    "start" TEXT NOT NULL DEFAULT '',
    "finish" TEXT NOT NULL DEFAULT '',
    "pax" INTEGER,
    "kidsPax" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'confirmed',
    "setupNotes" TEXT NOT NULL DEFAULT '',
    "setupImage" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "dietText" TEXT NOT NULL DEFAULT '',
    "extras" TEXT NOT NULL DEFAULT '',
    "refs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "threads" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manual" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scanSeen" JSONB,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "thankYouSent" BOOLEAN NOT NULL DEFAULT false,
    "numbersAt" TEXT NOT NULL DEFAULT '',
    "oldStatus" TEXT NOT NULL DEFAULT '',
    "updatedAt" TEXT NOT NULL DEFAULT '',
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_function_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_invoice" (
    "id" TEXT NOT NULL,
    "functionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'other',
    "label" TEXT NOT NULL DEFAULT '',
    "number" TEXT NOT NULL DEFAULT '',
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paidAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "due" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'outstanding',
    "paidAt" TEXT NOT NULL DEFAULT '',
    "paidHow" TEXT NOT NULL DEFAULT '',
    "file" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "manual" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TEXT NOT NULL DEFAULT '',
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_order_item" (
    "id" TEXT NOT NULL,
    "functionId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "item" TEXT NOT NULL,
    "ratio" DOUBLE PRECISION,
    "computed" INTEGER NOT NULL DEFAULT 0,
    "override" INTEGER,
    "role" TEXT NOT NULL DEFAULT 'pastry',
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneBy" TEXT NOT NULL DEFAULT '',
    "doneAt" TEXT NOT NULL DEFAULT '',
    "due" TEXT NOT NULL DEFAULT '',
    "included" BOOLEAN NOT NULL DEFAULT true,
    "allergens" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allergensConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "allergyPlate" BOOLEAN NOT NULL DEFAULT false,
    "allergyNote" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_order_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_ratio" (
    "id" TEXT NOT NULL,
    "style" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "item" TEXT NOT NULL,
    "ratio" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "role" TEXT NOT NULL DEFAULT 'pastry',
    "allergens" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allergensConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "updatedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "fn_ratio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_package" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "price" DOUBLE PRECISION,
    "unit" TEXT NOT NULL DEFAULT 'pp',
    "category" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "fn_package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_allergen" (
    "id" TEXT NOT NULL,
    "section" TEXT NOT NULL DEFAULT '',
    "dish" TEXT NOT NULL,
    "allergens" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "fn_allergen_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_dietary" (
    "id" TEXT NOT NULL,
    "functionId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "guest" TEXT NOT NULL DEFAULT '',
    "requirement" TEXT NOT NULL DEFAULT '',
    "allergens" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_dietary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_guide" (
    "id" TEXT NOT NULL,
    "style" TEXT NOT NULL,
    "requirement" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "updatedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "fn_guide_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_run_item" (
    "id" TEXT NOT NULL,
    "functionId" TEXT NOT NULL,
    "time" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneBy" TEXT NOT NULL DEFAULT '',
    "doneAt" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_run_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_role" (
    "id" TEXT NOT NULL,
    "functionId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "staffId" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "fn_role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_enquiry" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "eventType" TEXT NOT NULL DEFAULT '',
    "pax" INTEGER,
    "date" TEXT NOT NULL DEFAULT '',
    "dateText" TEXT NOT NULL DEFAULT '',
    "time" TEXT NOT NULL DEFAULT '',
    "space" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'new',
    "notes" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "threadId" TEXT NOT NULL DEFAULT '',
    "functionId" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "manual" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "receivedAt" TEXT NOT NULL DEFAULT '',
    "lastFrom" TEXT NOT NULL DEFAULT '',
    "lastAt" TEXT NOT NULL DEFAULT '',
    "updatedAt" TEXT NOT NULL DEFAULT '',
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_enquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_todo" (
    "id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneBy" TEXT NOT NULL DEFAULT '',
    "doneAt" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_todo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_setup" (
    "id" TEXT NOT NULL,
    "style" TEXT NOT NULL,
    "image" TEXT NOT NULL,
    "caption" TEXT NOT NULL DEFAULT '',
    "addedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_setup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_flag" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "functionId" TEXT NOT NULL DEFAULT '',
    "enquiryId" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "fixes" JSONB,
    "status" TEXT NOT NULL DEFAULT 'open',
    "source" TEXT NOT NULL DEFAULT 'scan',
    "resolvedBy" TEXT NOT NULL DEFAULT '',
    "resolvedAt" TEXT NOT NULL DEFAULT '',
    "resolvedNote" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_flag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_log" (
    "id" TEXT NOT NULL,
    "functionId" TEXT NOT NULL DEFAULT '',
    "enquiryId" TEXT NOT NULL DEFAULT '',
    "at" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "by" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'staff',
    "link" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_email" (
    "id" TEXT NOT NULL,
    "functionId" TEXT NOT NULL,
    "at" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "link" TEXT NOT NULL DEFAULT '',
    "threadId" TEXT NOT NULL DEFAULT '',
    "ref" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fn_email_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fn_scan" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "stats" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fn_scan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fn_function_date_idx" ON "fn_function"("date");

-- CreateIndex
CREATE INDEX "fn_invoice_functionId_idx" ON "fn_invoice"("functionId");

-- CreateIndex
CREATE INDEX "fn_invoice_number_idx" ON "fn_invoice"("number");

-- CreateIndex
CREATE INDEX "fn_order_item_functionId_idx" ON "fn_order_item"("functionId");

-- CreateIndex
CREATE INDEX "fn_ratio_style_idx" ON "fn_ratio"("style");

-- CreateIndex
CREATE INDEX "fn_dietary_functionId_idx" ON "fn_dietary"("functionId");

-- CreateIndex
CREATE INDEX "fn_run_item_functionId_idx" ON "fn_run_item"("functionId");

-- CreateIndex
CREATE INDEX "fn_role_functionId_idx" ON "fn_role"("functionId");

-- CreateIndex
CREATE INDEX "fn_enquiry_threadId_idx" ON "fn_enquiry"("threadId");

-- CreateIndex
CREATE UNIQUE INDEX "fn_flag_key_key" ON "fn_flag"("key");

-- CreateIndex
CREATE INDEX "fn_flag_functionId_idx" ON "fn_flag"("functionId");

-- CreateIndex
CREATE INDEX "fn_flag_status_idx" ON "fn_flag"("status");

-- CreateIndex
CREATE INDEX "fn_log_functionId_idx" ON "fn_log"("functionId");

-- CreateIndex
CREATE INDEX "fn_email_functionId_idx" ON "fn_email"("functionId");

