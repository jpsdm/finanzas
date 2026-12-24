import { mcp } from '@/features/mcp';
import { refusal } from '@/features/mcp-access';

async function handle(request: Request) {
  return (await refusal(request)) ?? mcp.fetch(request);
}

export { handle as GET, handle as POST, handle as DELETE };
