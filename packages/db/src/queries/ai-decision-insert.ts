import pg from 'pg';

export type AiDecisionInsertParams = {
	sessionId: string;
	outcome: string;
	topSimilarity: number | null;
	candidates: any;
	model: string | null;
	promptVersion: string | null;
	latencyMs: number | null;
	rawResponse: string | null;
	error: string | null;
}

export type AiDecisionInsertResult = {
	id: string;
	session_id: string;
	outcome: string;
	created_at: Date;
}

export async function aiDecisionInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: AiDecisionInsertParams): Promise<AiDecisionInsertResult> {
	const sql = `
	INSERT INTO ai_decisions (session_id, outcome, top_similarity, candidates,
	                          model, prompt_version, latency_ms, raw_response, error)
	VALUES ($1, $2, $3, $4,
	        $5, $6, $7, $8, $9)
	RETURNING id, session_id, outcome, created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId, params.outcome, params.topSimilarity, params.candidates, params.model, params.promptVersion, params.latencyMs, params.rawResponse, params.error] })
		.then(res => mapArrayToAiDecisionInsertResult(res.rows[0]));
}

function mapArrayToAiDecisionInsertResult(data: any) {
	const result: AiDecisionInsertResult = {
		id: data[0],
		session_id: data[1],
		outcome: data[2],
		created_at: new Date(data[3])
	}
	return result;
}