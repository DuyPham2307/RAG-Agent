import { expertRag } from '@/lib/rag/expert';

export function POST(request: Request) {
  return expertRag(request, false);
}
