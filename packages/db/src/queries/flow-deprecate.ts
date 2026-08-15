import pg from 'pg';

export type FlowDeprecateData = {
	deprecatedBy: string | null;
	reason: string | null;
}

export type FlowDeprecateParams = {
	id: string;
}

export type FlowDeprecateResult = {
	id: string;
	status: ('active' | 'suggested' | 'disabled' | 'deprecated');
	deprecated_at: Date | null;
	deprecated_by: string | null;
	deprecation_reason: string | null;
}

export async function flowDeprecate(client: pg.Client | pg.Pool | pg.PoolClient, data: FlowDeprecateData, params: FlowDeprecateParams): Promise<FlowDeprecateResult> {
	const sql = `
	UPDATE flows
	SET status = 'deprecated', deprecated_at = now(), deprecated_by = $1,
	    deprecation_reason = $2, updated_at = now()
	WHERE id = $3
	RETURNING id, status, deprecated_at, deprecated_by, deprecation_reason
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.deprecatedBy, data.reason, params.id] })
		.then(res => mapArrayToFlowDeprecateResult(res.rows[0]));
}

function mapArrayToFlowDeprecateResult(data: any) {
	const result: FlowDeprecateResult = {
		id: data[0],
		status: data[1],
		deprecated_at: data[2] != null ? new Date(data[2]) : data[2],
		deprecated_by: data[3],
		deprecation_reason: data[4]
	}
	return result;
}