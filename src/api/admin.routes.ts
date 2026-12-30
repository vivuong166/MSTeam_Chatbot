import { Router } from "express";
import { deleteLocalConversation, deleteLocalConversationByRequest, getInteractions, getKpis } from "./admin.controller";
import { requireAdminKey } from "../middleware/adminAuth";

export const adminRouter = Router();

adminRouter.use("/admin", requireAdminKey);
adminRouter.get("/admin/kpi", getKpis);
adminRouter.get("/admin/interactions", getInteractions);
adminRouter.delete("/admin/conversations/:conversationId", deleteLocalConversation);
adminRouter.delete("/admin/conversations/by-request/:requestId", deleteLocalConversationByRequest);
