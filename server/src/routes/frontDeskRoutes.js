import { Router } from "express";
import { body, query } from "express-validator";
import { protect } from "../middleware/auth.js";
import { authorize } from "../middleware/rbac.js";
import { validate } from "../middleware/validate.js";
import * as desk from "../controllers/frontDeskController.js";

const router = Router();
router.use(protect, authorize("admin", "staff"));

router.get("/members", [query("q").optional().isString()], validate, desk.lookupMembers);

router.post(
  "/members",
  [
    body("firstName").trim().notEmpty().withMessage("First name is required"),
    body("lastName").trim().notEmpty().withMessage("Last name is required"),
    body("email").isEmail().withMessage("Valid email is required"),
    body("contactNumber").optional().trim(),
  ],
  validate,
  desk.registerWalkInMember
);

router.post(
  "/sales",
  [
    body("memberId").isMongoId().withMessage("memberId is required"),
    body("planId").isMongoId().withMessage("planId is required"),
    body("method").optional().isIn(["gcash", "paymaya", "bank_transfer", "cash", "other"]),
    body("referenceNumber").optional().trim().isLength({ max: 100 }),
    body("promoCode").optional().trim(),
  ],
  validate,
  desk.recordWalkInSale
);

export default router;
