import pg from 'pg';

export type SessionInsertParams = {
	websiteId: string;
	clientSessionId: string;
	label: string | null;
	environment: any;
	initialState: any;
	ingestIp: string | null;
}

export type SessionInsertResult = {
	id: string;
	website_id: string;
	status: ('recording' | 'complete' | 'abandoned' | 'discarded');
	started_at: Date;
}

export async function sessionInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: SessionInsertParams): Promise<SessionInsertResult> {
	const sql = `
	INSERT INTO sessions (website_id, client_session_id, label, environment, initial_state, ingest_ip)
	VALUES ($1, $2, $3, $4, $5, $6)
	ON CONFLICT (website_id, client_session_id) DO UPDATE SET label = EXCLUDED.label
	RETURNING id, website_id, status, started_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.clientSessionId, params.label, params.environment, params.initialState, params.ingestIp] })
		.then(res => mapArrayToSessionInsertResult(res.rows[0]));
}

function mapArrayToSessionInsertResult(data: any) {
	const result: SessionInsertResult = {
		id: data[0],
		website_id: data[1],
		status: data[2],
		started_at: new Date(data[3])
	}
	return result;
}