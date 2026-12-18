import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  showOrders,
  showOrder,
  acceptQuote,
  removeOrder,
} from "../controllers/orderController.js";

const router = Router();

router.use(requireAuth);

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", showOrders);
router.get("/:id", showOrder);
router.post("/:id/accept-delivery-quote", acceptQuote);
router.post("/:id/remove", removeOrder);

export default router;