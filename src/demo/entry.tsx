import { installDemoAdapter } from "../api";
import { demoRequest, openSample, resetDemo } from "./index";
import "./demo.css";

installDemoAdapter(demoRequest);
document.getElementById("demo-reset")!.addEventListener("click", resetDemo);
void openSample().then(() => import("../main"));
