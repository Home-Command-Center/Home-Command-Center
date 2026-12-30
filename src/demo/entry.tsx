import { installDemoAdapter } from "../api";
import { demoRequest, resetDemo } from "./index";
import "./demo.css";

installDemoAdapter(demoRequest);
document.getElementById("demo-reset")!.addEventListener("click", resetDemo);
void import("../main");
