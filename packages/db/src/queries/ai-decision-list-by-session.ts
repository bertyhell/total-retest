import pg from 'pg';

export type AiDecisionListBySessionParams = {
	sessionId: string;
}

export type AiDecisionListBySessionResult = {
	id: string;
	outcome: string;
	top_similarity: number | null;
	candidates: any;
	model: string | null;
	prompt_version: string | null;
	latency_ms: number | null;
	raw_response: string | null;
	error: string | null;
	created_at: Date;
}

export async function aiDecisionListBySession(client: pg.Client | pg.Pool | pg.PoolClient, params: AiDecisionListBySessionParams): Promise<AiDecisionListBySessionResult[]> {
	const sql = `
	SELECT id, outcome, top_similarity, candidates, model, prompt_version,
	       latency_ms, raw_response, error, created_at
	FROM ai_decisions WHERE session_id = $1 ORDER BY created_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId] })
		.then(res => res.rows.map(row => mapArrayToAiDecisionListBySessionResult(row)));
}

function mapArrayToAiDecisionListBySessionResult(data: any) {
	const result: AiDecisionListBySessionResult = {
		id: data[0],
		outcome: data[1],
		top_similarity: data[2],
		candidates: data[3],
		model: data[4],
		prompt_version: data[5],
		latency_ms: data[6],
		raw_response: data[7],
		error: data[8],
		created_at: new Date(data[9])
	}
	return result;
}