import { Router } from "express";
import { handleAiReply } from "./ai.controller";
import { handleCourseTree } from "./courseTree.controller";

export const aiRouter = Router();

aiRouter.get("/ai/course-trees/:treeId.svg", handleCourseTree);
aiRouter.post("/ai/reply", handleAiReply);
