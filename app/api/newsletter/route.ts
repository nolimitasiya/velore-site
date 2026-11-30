import type { NextRequest } from "next/server";
import { POST as subscribe } from "./subscribe/route";

export const runtime = "nodejs";

// Retain compatibility without bypassing validation or consent checks.
export async function POST(request: NextRequest) {
  return subscribe(request);
}
