import { Router } from "express";
import { protect } from "../middleware/auth.js";
import { authorize } from "../middleware/rbac.js";
import { authLimiter } from "../middleware/authLimiter.js";
import { uploadBackup } from "../middleware/uploadBackup.js";
import * as backup from "../controllers/backupController.js";

const router = Router();
router.use(protect, authorize("admin"));

router.get("/status", backup.getStatus);
router.post("/download", authLimiter, backup.downloadBackup);
router.post("/check", uploadBackup, backup.checkBackup);
router.post("/restore", authLimiter, uploadBackup, backup.startRestore);

export default router;
