import {lobbyDocument} from '../document';
export const dynamic = 'force-static';
export function GET() { return lobbyDocument(false); }
