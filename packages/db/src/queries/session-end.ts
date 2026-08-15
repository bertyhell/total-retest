import pg from 'pg';

export type SessionEndData = {
	status: ('recording' | 'complete' | 'abandoned' | 'discarded');
	endReason: string | null;
	customValues: any | null;
}

export type SessionEndParams = {
	id: string;
}

export type SessionEndResult = {
	id: string;
	website_id: string;
	step_count: number;
}

export async function sessionEnd(client: pg.Client | pg.Pool | pg.PoolClient, data: SessionEndData, params: SessionEndParams): Promise<SessionEndResult> {
	const sql = `
	UPDATE sessions
	SET status = $1, ended_at = now(), end_reason = $2, custom_values = $3
	WHERE id = $4
	RETURNING id, website_id, step_count
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.status, data.endReason, data.customValues, params.id] })
		.then(res => mapArrayToSessionEndResult(res.rows[0]));
}

function mapArrayToSessionEndResult(data: any) {
	const result: SessionEndResult = {
		id: data[0],
		website_id: data[1],
		step_count: data[2]
	}
	return result;
}