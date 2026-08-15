import pg from 'pg';

export type SessionListUntriagedParams = {
	websiteId: string;
}

export type SessionListUntriagedResult = {
	id: string;
	website_id: string;
	step_count: number;
	started_at: Date;
}

export async function sessionListUntriaged(client: pg.Client | pg.Pool | pg.PoolClient, params: SessionListUntriagedParams): Promise<SessionListUntriagedResult[]> {
	const sql = `
	SELECT id, website_id, step_count, started_at
	FROM sessions
	WHERE website_id = $1 AND triaged_at IS NULL AND status = 'complete'
	ORDER BY started_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId] })
		.then(res => res.rows.map(row => mapArrayToSessionListUntriagedResult(row)));
}

function mapArrayToSessionListUntriagedResult(data: any) {
	const result: SessionListUntriagedResult = {
		id: data[0],
		website_id: data[1],
		step_count: data[2],
		started_at: new Date(data[3])
	}
	return result;
}