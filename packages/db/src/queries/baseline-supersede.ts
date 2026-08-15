import pg from 'pg';

export type BaselineSupersedeData = {
	supersededBy: string | null;
}

export type BaselineSupersedeParams = {
	flowId: string;
	stepIndex: number;
}

export type BaselineSupersedeResult = {
	id: string;
}

export async function baselineSupersede(client: pg.Client | pg.Pool | pg.PoolClient, data: BaselineSupersedeData, params: BaselineSupersedeParams): Promise<BaselineSupersedeResult> {
	const sql = `
	UPDATE baselines SET superseded_at = now(), superseded_by = $1
	WHERE flow_id = $2 AND step_index = $3 AND superseded_at IS NULL
	RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.supersededBy, params.flowId, params.stepIndex] })
		.then(res => mapArrayToBaselineSupersedeResult(res.rows[0]));
}

function mapArrayToBaselineSupersedeResult(data: any) {
	const result: BaselineSupersedeResult = {
		id: data[0]
	}
	return result;
}