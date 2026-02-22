import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";

// POST /api/agents/report - Agent reports activity/work done
// Body: {
//   session_key: string,
//   activity_type: "task_completed" | "code_pushed" | "error" | "note" | "status_update",
//   message: string,
//   task_id?: string
// }
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { session_key, activity_type, message, task_id } = body;

    if (!session_key) {
      return NextResponse.json({ error: "session_key required" }, { status: 400 });
    }
    if (!activity_type || !message) {
      return NextResponse.json(
        { error: "activity_type and message required" },
        { status: 400 }
      );
    }

    const supabase = createServerClient();

    // Find agent by session key
    const { data: agent } = await supabase
      .from("mc_agents")
      .select("id, name")
      .eq("session_key", session_key)
      .single();

    if (!agent) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }

    // Log the activity
    const { data: activity, error } = await supabase
      .from("mc_activity")
      .insert({
        agent_id: agent.id,
        activity_type,
        message: `${agent.name}: ${message}`,
        task_id: task_id || null,
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // If task_completed, auto-update the task status
    if (activity_type === "task_completed" && task_id) {
      await supabase
        .from("mc_tasks")
        .update({ status: "done", updated_at: new Date().toISOString() })
        .eq("id", task_id);
    }

    // Update agent heartbeat timestamp since they're clearly active
    await supabase
      .from("mc_agents")
      .update({
        last_heartbeat: new Date().toISOString(),
        status: activity_type === "error" ? "blocked" : "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", agent.id);

    return NextResponse.json({ activity, agent_name: agent.name }, { status: 201 });
  } catch (err) {
    console.error("Agent report error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
