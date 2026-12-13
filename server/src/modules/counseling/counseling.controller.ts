import { FastifyRequest, FastifyReply } from 'fastify';
import { parseBody } from '../shared/utils/validation.js';
import { CreateCounselingSchema, UpdateCounselingSchema } from './counseling.schema.js';
import { counselingService } from './counseling.service.js';
import { dbFindUserByIdOrUid } from '../shared/db/index.js';
import { getInstitutionTimezone } from '../institutions/institution.service.js';
import { todayInZone } from '../shared/utils/institutionTime.js';

export async function listCounselingRecordsHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const user = (request as any).user;
    const instCode = user?.institutionCode;
    if (!instCode) {
      return reply.status(403).send({
        success: false,
        error: { message: 'TENANT_REQUIRED: No institution assigned to current user account.' },
      });
    }

    const records = await counselingService.listRecords(instCode);
    return reply.send({ success: true, data: records });
  } catch (err: any) {
    return reply.status(err?.statusCode || 500).send({
      success: false,
      error: { code: err?.code, message: err.message || 'Failed to list counseling records' },
    });
  }
}

export async function createCounselingRecordHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const user = (request as any).user;
    const instCode = user?.institutionCode;
    if (!instCode) {
      return reply.status(403).send({
        success: false,
        error: { message: 'TENANT_REQUIRED: No institution assigned to current user account.' },
      });
    }

    const body = parseBody(CreateCounselingSchema, request.body);

    const author = await dbFindUserByIdOrUid(user.uid);

    const created = await counselingService.createRecord(instCode, {
      studentId: body.studentId,
      studentName: body.studentName,
      gradeSection: body.gradeSection,
      counselorId: user.uid,
      // Never a client-supplied name: the record is authored by the signed-in user.
      counselorName: author?.fullName || user.email || 'Guidance Counselor',
      concernCategory: body.concernCategory,
      severity: body.severity,
      actionPlan: body.actionPlan,
      parentContacted: body.parentContacted,
      status: body.status,
      date: body.date || todayInZone(await getInstitutionTimezone(user.institutionCode)),
      lastFollowUpDate: body.lastFollowUpDate,
    });

    return reply.status(201).send({ success: true, data: created });
  } catch (err: any) {
    return reply.status(err?.statusCode || 500).send({
      success: false,
      error: { code: err?.code, message: err.message || 'Failed to create counseling record' },
    });
  }
}

export async function updateCounselingRecordHandler(request: FastifyRequest, reply: FastifyReply) {
  try {
    const user = (request as any).user;
    const instCode = user?.institutionCode;
    if (!instCode) {
      return reply.status(403).send({
        success: false,
        error: { message: 'TENANT_REQUIRED: No institution assigned to current user account.' },
      });
    }

    const { id } = request.params as { id: string };
    const body = parseBody(UpdateCounselingSchema, request.body);

    const updated = await counselingService.updateRecord(instCode, id, {
      status: body.status,
      actionPlan: body.actionPlan,
      lastFollowUpDate: body.lastFollowUpDate,
      parentContacted: body.parentContacted,
    });

    if (!updated) {
      return reply.status(404).send({
        success: false,
        error: { message: 'Counseling record not found' },
      });
    }

    return reply.send({ success: true, data: updated });
  } catch (err: any) {
    return reply.status(err?.statusCode || 500).send({
      success: false,
      error: { code: err?.code, message: err.message || 'Failed to update counseling record' },
    });
  }
}
