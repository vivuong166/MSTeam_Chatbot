import { Router } from "express";
import {
  getBotControlOverview,
  getBotControlStatus,
  recordManualTranscript,
  updateBotControlSettings,
  updateBotControlStatus
} from "./botControl.controller";

export const botControlRouter = Router();

botControlRouter.get("/bot-control/status", getBotControlStatus);
botControlRouter.post("/bot-control/status", updateBotControlStatus);
botControlRouter.get("/bot-control/overview", getBotControlOverview);
botControlRouter.post("/bot-control/settings", updateBotControlSettings);
botControlRouter.post("/bot-control/transcript", recordManualTranscript);
