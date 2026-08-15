import pg from 'pg';

export type ResultSetStatusData = {
	status: ('passed' | 'failed' | 'error' | 'approved' | 'new_baseline');
	reviewedBy: string | null;
	note: string | null;
}

export type ResultSetStatusParams = {
	id: string;
}

export type ResultSetStatusResult = {
	id: string;
	status: ('passed' | 'failed' | 'error' | 'approved' | 'new_baseline');
	reviewed_by: string | null;
	reviewed_at: Date | null;
	review_note: string | null;
}

export async function resultSetStatus(client: pg.Client | pg.Pool | pg.PoolClient, data: ResultSetStatusData, params: ResultSetStatusParams): Promise<ResultSetStatusResult> {
	const sql = `
	UPDATE test_results
	SET status = $1, reviewed_by = $2, reviewed_at = now(), review_note = $3
	WHERE id = $4
	RETURNING id, status, reviewed_by, reviewed_at, review_note
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.status, data.reviewedBy, data.note, params.id] })
		.then(res => mapArrayToResultSetStatusResult(res.rows[0]));
}

function mapArrayToResultSetStatusResult(data: any) {
	const result: ResultSetStatusResult = {
		id: data[0],
		status: data[1],
		reviewed_by: data[2],
		reviewed_at: data[3] != null ? new Date(data[3]) : data[3],
		review_note: data[4]
	}
	return result;
}