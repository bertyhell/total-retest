import pg from 'pg';

export type SessionSetStatusData = {
	status: ('recording' | 'complete' | 'abandoned' | 'discarded');
}

export type SessionSetStatusParams = {
	id: string;
}

export type SessionSetStatusResult = {
	id: string;
}

export async function sessionSetStatus(client: pg.Client | pg.Pool | pg.PoolClient, data: SessionSetStatusData, params: SessionSetStatusParams): Promise<SessionSetStatusResult> {
	const sql = `
	UPDATE sessions SET status = $1 WHERE id = $2 RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.status, params.id] })
		.then(res => mapArrayToSessionSetStatusResult(res.rows[0]));
}

function mapArrayToSessionSetStatusResult(data: any) {
	const result: SessionSetStatusResult = {
		id: data[0]
	}
	return result;
}