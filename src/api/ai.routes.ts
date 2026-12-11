import { Router } from "express";
import { handleAiReply } from "./ai.controller";
import { handleCourseTree, handleCsvConditionTree } from "./courseTree.controller";

export const aiRouter = Router();

aiRouter.get("/ai/course-trees/:treeId.png", handleCourseTree);
aiRouter.get("/ai/course-trees/:treeId.svg", handleCsvConditionTree);
aiRouter.post("/ai/reply", handleAiReply);
