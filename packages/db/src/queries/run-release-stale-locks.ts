import pg from 'pg';

export type RunReleaseStaleLocksParams = {
	staleSeconds: number;
}

export type RunReleaseStaleLocksResult = {
	id: string;
}

export async function runReleaseStaleLocks(client: pg.Client | pg.Pool | pg.PoolClient, params: RunReleaseStaleLocksParams): Promise<RunReleaseStaleLocksResult> {
	const sql = `
	UPDATE test_runs
	SET status = 'queued', locked_by = NULL, locked_at = NULL
	WHERE status = 'running' AND locked_at < now() - make_interval(secs => $1)
	RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.staleSeconds] })
		.then(res => mapArrayToRunReleaseStaleLocksResult(res.rows[0]));
}

function mapArrayToRunReleaseStaleLocksResult(data: any) {
	const result: RunReleaseStaleLocksResult = {
		id: data[0]
	}
	return result;
}