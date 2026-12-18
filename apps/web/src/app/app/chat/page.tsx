import type { Metadata } from "next";
import { ChatView } from "@/components/chat/chat-view";

export const metadata: Metadata = { title: "Chat con el agente" };

export default function ChatPage() {
  return <ChatView />;
}
