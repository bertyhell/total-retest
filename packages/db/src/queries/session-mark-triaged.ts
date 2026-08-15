import pg from 'pg';

export type SessionMarkTriagedParams = {
	id: string;
}

export type SessionMarkTriagedResult = {
	id: string;
}

export async function sessionMarkTriaged(client: pg.Client | pg.Pool | pg.PoolClient, params: SessionMarkTriagedParams): Promise<SessionMarkTriagedResult> {
	const sql = `
	UPDATE sessions SET triaged_at = now() WHERE id = $1 RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => mapArrayToSessionMarkTriagedResult(res.rows[0]));
}

function mapArrayToSessionMarkTriagedResult(data: any) {
	const result: SessionMarkTriagedResult = {
		id: data[0]
	}
	return result;
}