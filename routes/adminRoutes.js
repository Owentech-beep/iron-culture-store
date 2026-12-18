import { Router } from "express";
import { requireAuth, requireAdmin } from "../middleware/authMiddleware.js";
import { showDashboard } from "../controllers/adminController.js";
import {
  showProducts,
  showNewProduct,
  showEditProduct,
  saveProduct,
  archiveProduct,
  addVariant,
  saveVariantPrices,
} from "../controllers/adminProductController.js";
import {
  showCatalogue,
  saveCatalogue,
} from "../controllers/adminCatalogueController.js";
import { receiveProductImage } from "../middleware/imageUploadMiddleware.js";
import {
  uploadMainImage,
  uploadSecondImage,
  removeMainImage,
  removeSecondImage,
} from "../controllers/adminImageController.js";
import {
  showAdminOrders,
  showAdminOrder,
  submitDeliveryQuote,
  submitOrderStatus,
  submitSandboxRecovery,
  submitLiveRecovery,
  submitReconciliationResolution,
  submitOzowStatusCheck,
  submitOrderDeletion,
  submitOrderUnarchive,
} from "../controllers/adminOrderController.js";
import {
  showCustomers,
  showCustomer,
} from "../controllers/adminCustomerController.js";
import { receiveBrandLogo } from "../middleware/brandLogoUploadMiddleware.js";
import { uploadBrandLogo } from "../controllers/adminBrandLogoController.js";
import { deleteCatalogueRecord } from "../controllers/adminDeletionController.js";
import {
  uploadNutritionImage,
  removeNutritionImage,
} from "../controllers/adminNutritionController.js";
import { showGoals, saveGoal } from "../controllers/adminGoalController.js";
import {
  showSlides,
  uploadSlide,
  saveSlide,
  removeSlide,
} from "../controllers/adminSlideController.js";
import { receiveHomeSlide } from "../middleware/homeSlideUploadMiddleware.js";
import {
  showCostInventory,
  receivePurchase,
  saveOpeningCost,
  correctStock,
} from "../controllers/adminStockCostController.js";

const router = Router();

router.use(requireAuth);
router.use(requireAdmin);

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("X-Robots-Tag", "noindex, nofollow");
  next();
});

router.get("/", showDashboard);
router.get("/products", showProducts);
router.get("/products/new", showNewProduct);
router.post("/products", saveProduct);

router.get("/products/:id/edit", showEditProduct);
router.post("/products/:id", saveProduct);
router.post("/products/:id/archive", archiveProduct);
router.post("/products/:id/variants", addVariant);
router.post("/products/:id/variants/:variantId/prices", saveVariantPrices);

router.get("/inventory", showCostInventory);
router.post("/inventory/:id", correctStock);
router.post("/inventory/:id/receive", receivePurchase);
router.post("/inventory/:id/opening-cost", saveOpeningCost);
router.get("/catalogue/:kind", showCatalogue);
router.post("/catalogue/:kind", saveCatalogue);
router.post("/catalogue/:kind/:id", saveCatalogue);
router.get("/goals", showGoals);
router.post("/goals/:slug", saveGoal);
router.get("/slides", showSlides);
router.post("/slides/upload", receiveHomeSlide, uploadSlide);
router.post("/slides/:id/save", saveSlide);
router.post("/slides/:id/remove", removeSlide);

router.post("/products/:id/image", receiveProductImage, uploadMainImage);
router.post(
  "/products/:id/second-image",
  receiveProductImage,
  uploadSecondImage,
);
router.post("/products/:id/image/remove", removeMainImage);
router.post("/products/:id/second-image/remove", removeSecondImage);
router.get("/orders", showAdminOrders);
router.get("/orders/:id", showAdminOrder);
router.get("/customers", showCustomers);
router.get("/customers/:id", showCustomer);
router.post("/orders/:id/delivery-quote", submitDeliveryQuote);
router.post("/orders/:id/status", submitOrderStatus);
router.post(
  "/orders/:id/payments/:paymentId/close-sandbox",
  submitSandboxRecovery,
);
router.post(
  "/orders/:id/payments/:paymentId/close-live",
  submitLiveRecovery,
);
router.post(
  "/orders/:id/reconciliation/:alertId/resolve",
  submitReconciliationResolution,
);
router.post(
  "/orders/:id/payments/:paymentId/check-ozow",
  submitOzowStatusCheck,
);
router.post("/orders/:id/delete", submitOrderDeletion);
router.post("/orders/:id/unarchive", submitOrderUnarchive);
router.post("/catalogue/brands/:id/logo", receiveBrandLogo, uploadBrandLogo);
router.post("/cleanup/:kind/:id", deleteCatalogueRecord);
router.post(
  "/products/:id/nutrition-image",
  receiveProductImage,
  uploadNutritionImage,
);

router.post("/products/:id/nutrition-image/remove", removeNutritionImage);

export default router;
