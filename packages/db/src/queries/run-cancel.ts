import pg from 'pg';

export type RunCancelParams = {
	id: string;
}

export type RunCancelResult = {
	id: string;
	status: ('queued' | 'running' | 'completed' | 'failed' | 'cancelled');
}

export async function runCancel(client: pg.Client | pg.Pool | pg.PoolClient, params: RunCancelParams): Promise<RunCancelResult> {
	const sql = `
	UPDATE test_runs SET status = 'cancelled', finished_at = now()
	WHERE id = $1 AND status IN ('queued', 'running')
	RETURNING id, status
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => mapArrayToRunCancelResult(res.rows[0]));
}

function mapArrayToRunCancelResult(data: any) {
	const result: RunCancelResult = {
		id: data[0],
		status: data[1]
	}
	return result;
}