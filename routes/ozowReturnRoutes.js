import express from "express";
import {
  createOzowReturnHandler,
} from "../controllers/ozowReturnController.js";

export function createOzowReturnRouter(dependencies) {
  const router = express.Router();
  const handler = createOzowReturnHandler(dependencies);

  router.get("/return/:orderId", handler);
  router.post(
    "/return/:orderId",
    express.urlencoded({ extended: false, limit: "20kb" }),
    handler,
  );

  return router;
}

export default createOzowReturnRouter();
