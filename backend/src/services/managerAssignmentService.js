import mongoose from "mongoose";
import Account from "../models/Account.js";
import ManagerAssignment from "../models/ManagerAssignment.js";
import {
  getCurrentManagerMonth,
  getManagerAssignmentStatus,
  getRoleAfterManagerActivation,
  isValidManagerMonth,
} from "../utils/managerAssignmentRules.js";
import { hasManagerAccess } from "../utils/managerAccess.js";
import { resolveStoredImagePath } from "../utils/profileImage.js";

const ACCOUNT_ROLES = ["member", "manager", "admin"];
const MANAGER_BLOCKS = ["A", "B"];
const USER_FIELDS = "memberId name block room status profileImage updatedAt";
const ACCOUNT_FIELDS = "loginId role isActive isDemo managedBlocks managerType user";

const nextManagerMonth = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
};

const getManagerMonthRange = (startMonth, endMonth) => {
  const end = endMonth && isValidManagerMonth(endMonth) && endMonth >= startMonth
    ? endMonth
    : startMonth;
  const months = [];
  for (let month = startMonth; month <= end;) {
    months.push(month);
    month = nextManagerMonth(month);
  }
  return months;
};

const getAssignmentManagerType = (assignment, month) => (
  assignment?.managerTypeByMonth?.find((entry) => entry.month === month)?.managerType ||
  assignment?.managerType ||
  "main"
);

const assignmentError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const getAppointingManagerBlock = (account) => {
  if (!hasManagerAccess(account)) {
    throw assignmentError("Active manager responsibility required.", 403);
  }
  const block = account.managerAssignmentBlock ||
    account.managedBlocks?.find((value) => MANAGER_BLOCKS.includes(value)) ||
    account.user?.block;
  if (!MANAGER_BLOCKS.includes(block)) {
    throw assignmentError("Your assigned manager block could not be determined.", 403);
  }
  return block;
};

const getPerson = (account) => {
  const user = account?.user;
  return {
    accountId: account?._id ? String(account._id) : "",
    name: user?.name || (account?.role === "admin" ? "Administrator account" : "Member account"),
    loginId: account?.loginId || "",
    memberId: user?.memberId || "",
    block: user?.block || "",
    room: user?.room || "",
    profileImage: resolveStoredImagePath(
      user?.profileImage || "",
      user?.updatedAt?.toISOString?.() || ""
    ),
    role: account?.role || "",
    managerType: account?.managerType || "main",
    accountActive: Boolean(account?.isActive),
    profileActive: !user || user.status === "active",
  };
};

const isEligibleAccount = (account) => Boolean(
  account?.isActive &&
  !account?.isDemo &&
  ACCOUNT_ROLES.includes(account?.role) &&
  (account.role === "admin" ? !account.user || account.user.status === "active" : account.user?.status === "active")
);

const getAccountBlocks = (account) => {
  const blocks = new Set((account?.managedBlocks || []).filter((block) => MANAGER_BLOCKS.includes(block)));
  if (MANAGER_BLOCKS.includes(account?.user?.block)) blocks.add(account.user.block);
  return [...blocks];
};

const getLegacyManagers = async ({
  exceptAccountId,
  block,
  session,
  AccountModel = Account,
  AssignmentModel = ManagerAssignment,
} = {}) => {
  const assignedAccounts = await AssignmentModel.distinct(
    "account",
    {},
    session ? { session } : undefined
  );
  const query = {
    role: "manager",
    isActive: true,
    isDemo: { $ne: true },
    _id: { $nin: assignedAccounts },
  };
  if (exceptAccountId) query._id.$ne = exceptAccountId;

  const accounts = await AccountModel.find(query)
    .select(ACCOUNT_FIELDS)
    .populate("user", USER_FIELDS)
    .session(session || null)
    .lean();
  if (!block) return accounts;
  return accounts.filter((account) => {
    const blocks = getAccountBlocks(account);
    return blocks.length === 0 || blocks.includes(block);
  });
};

export const activateDueAssignments = async (
  now = new Date(),
  { AccountModel = Account, AssignmentModel = ManagerAssignment } = {}
) => {
  const currentMonth = getCurrentManagerMonth(now);
  for (const block of MANAGER_BLOCKS) {
    const assignments = await AssignmentModel.find({
      settledAt: null,
      block,
      startMonth: { $lte: currentMonth },
    })
      .sort({ startMonth: 1, createdAt: 1 })
      .lean();
    for (const assignment of assignments) {
      if (assignment.activatedAt) {
        const account = await AccountModel.findById(assignment.account).select("role isActive").lean();
        if (account?.isActive && account.role === "member") {
          await AccountModel.updateOne(
            { _id: assignment.account, role: "member", isActive: true },
            { $set: { role: getRoleAfterManagerActivation(account.role) } }
          );
        }
        continue;
      }

      const target = await AccountModel.findById(assignment.account)
        .select(ACCOUNT_FIELDS)
        .populate("user", USER_FIELDS)
        .lean();
      if (!isEligibleAccount(target)) continue;

      const earlierOpenAssignment = await AssignmentModel.findOne({
        settledAt: null,
        block,
        startMonth: { $lt: assignment.startMonth },
        endMonth: { $gte: assignment.startMonth },
      }).select("_id").lean();
      if (earlierOpenAssignment) continue;

      const legacyManagers = await getLegacyManagers({
        exceptAccountId: assignment.account,
        block,
        AccountModel,
        AssignmentModel,
      });
      if (legacyManagers.length > 0) continue;

      const activated = await AssignmentModel.findOneAndUpdate(
        { _id: assignment._id, activatedAt: null, settledAt: null },
        { $set: { activatedAt: now } },
        { new: true }
      ).lean();
      if (!activated) continue;

      if (target.role === "member") {
        await AccountModel.updateOne(
          { _id: assignment.account, role: "member", isActive: true },
          { $set: { role: getRoleAfterManagerActivation(target.role) } }
        );
      }
    }
  }
};

export const resolveManagerAssignmentContext = async (
  account,
  now = new Date(),
  { AssignmentModel = ManagerAssignment, activateAssignments = activateDueAssignments } = {}
) => {
  if (!account?._id) return account;

  await activateAssignments(now);

  const assignment = await AssignmentModel.findOne({
    account: account._id,
    settledAt: null,
  })
    .sort({ startMonth: -1 })
    .lean();
  const currentMonth = getCurrentManagerMonth(now);
  const status = assignment
    ? getManagerAssignmentStatus({ assignment, currentMonth })
    : null;

  if (assignment?.activatedAt && assignment.startMonth <= currentMonth && account.role === "member") {
    account.role = getRoleAfterManagerActivation(account.role);
  }
  account.managerAssignmentStatus = status;
  account.hasManagerResponsibilities = Boolean(
    account.managedBlocks?.length ||
    status === "active" ||
    status === "awaiting_settlement"
  );
  account.managerAssignmentBlock = assignment?.block ||
    account.managedBlocks?.find((block) => MANAGER_BLOCKS.includes(block)) ||
    account.user?.block ||
    null;
  account.managerType = assignment
    ? getAssignmentManagerType(assignment, currentMonth)
    : account.managerType || "main";
  account.managerTypeByMonth = assignment?.managerTypeByMonth || [];
  account.managerMonths = assignment
    ? getManagerMonthRange(assignment.startMonth, assignment.endMonth)
    : [];
  account.managerClosedMonths = assignment?.closedMonths?.map((entry) => entry.month) || [];
  account.managerAssignmentStartMonth = assignment?.startMonth || null;
  account.managerAssignmentEndMonth = assignment?.endMonth || assignment?.startMonth || null;
  return account;
};

export const createManagerAssignment = async ({
  accountId,
  startMonth,
  endMonth,
  block,
  managerType = "main",
  actor,
  now = new Date(),
  AccountModel = Account,
  AssignmentModel = ManagerAssignment,
  startSession = () => mongoose.startSession(),
}) => {
  if (!actor?._id) {
    throw assignmentError("An authenticated appointing account is required.", 403);
  }
  if (!mongoose.isValidObjectId(accountId)) {
    throw assignmentError("Choose a valid person to assign.");
  }
  if (!MANAGER_BLOCKS.includes(block)) {
    throw assignmentError("Choose Block A or Block B for this assignment.");
  }
  if (!["main", "sub"].includes(managerType)) {
    throw assignmentError("Choose Main Manager or Sub Manager.");
  }
  const isAdmin = actor.role === "admin";
  if (!isAdmin && getAppointingManagerBlock(actor) !== block) {
    throw assignmentError("You can appoint a manager only for your assigned block.", 403);
  }
  if (!isValidManagerMonth(startMonth)) {
    throw assignmentError("Choose a valid manager month.");
  }
  const normalizedEndMonth = endMonth || startMonth;
  if (!isValidManagerMonth(normalizedEndMonth) || normalizedEndMonth < startMonth) {
    throw assignmentError("End month must be the start month or a later month.");
  }

  const currentMonth = getCurrentManagerMonth(now);
  if (startMonth < currentMonth) {
    throw assignmentError("The manager month cannot be in the past.");
  }

  const session = await startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const target = await AccountModel.findOne({
        _id: accountId,
        isDemo: { $ne: true },
      })
        .select(ACCOUNT_FIELDS)
        .populate("user", USER_FIELDS)
        .session(session);

      if (!target || !isEligibleAccount(target)) {
        throw assignmentError("This person is not eligible for manager responsibility.");
      }
      if (target.user && target.user.block !== block) {
        throw assignmentError(`The selected member does not belong to Block ${block}.`);
      }
      if (!isAdmin && !["member", "manager"].includes(target.role)) {
        throw assignmentError("Managers can appoint only an eligible member in their block.");
      }

      const existingForAccount = await AssignmentModel.findOne({
        account: target._id,
        settledAt: null,
      }).session(session).lean();
      if (existingForAccount) {
        const existingEndMonth = existingForAccount.endMonth || existingForAccount.startMonth;
        if (
          existingForAccount.block !== block ||
          startMonth !== nextManagerMonth(existingEndMonth)
        ) {
          throw assignmentError("This person can only continue an assignment in the same block for the next consecutive month.", 409);
        }
      }

      const existingForMonth = await AssignmentModel.findOne({
        settledAt: null,
        block,
        startMonth: { $lte: startMonth },
        endMonth: { $gte: startMonth },
      }).session(session).lean();
      if (
        existingForMonth &&
        String(existingForMonth._id) !== String(existingForAccount?._id)
      ) {
        throw assignmentError(`A Block ${block} manager is already assigned for that month.`, 409);
      }

      if (existingForAccount) {
        const extended = await AssignmentModel.findOneAndUpdate(
          { _id: existingForAccount._id, settledAt: null },
          {
            $set: { endMonth: startMonth },
            $push: { managerTypeByMonth: { month: startMonth, managerType } },
          },
          { new: true, session }
        ).lean();
        if (!extended) throw assignmentError("This manager assignment has already changed.", 409);
        await target.save({ session });
        created = {
          assignmentId: String(extended._id),
          accountId: String(target._id),
          startMonth: extended.startMonth,
          endMonth: startMonth,
          block,
          managerType,
          activatedAt: extended.activatedAt,
          status: extended.activatedAt ? "active" : "scheduled",
          extended: true,
        };
        return;
      }

      let activatedAt = null;
      if (startMonth === currentMonth) {
        const earlierOpenAssignment = await AssignmentModel.exists({
          settledAt: null,
          block,
          startMonth: { $lte: currentMonth },
          $or: [
            { endMonth: { $gte: currentMonth } },
            { endMonth: null, startMonth: currentMonth },
          ],
        }).session(session);
        const legacyManagers = await getLegacyManagers({
          exceptAccountId: target._id,
          block,
          session,
          AccountModel,
          AssignmentModel,
        });
        if (!earlierOpenAssignment && legacyManagers.length === 0) activatedAt = now;
      }

      const [assignment] = await AssignmentModel.create(
        [{
          account: target._id,
          startMonth,
          endMonth: normalizedEndMonth,
          block,
          managerType,
          managerTypeByMonth: getManagerMonthRange(startMonth, normalizedEndMonth)
            .map((month) => ({ month, managerType })),
          activatedAt,
          createdBy: actor._id,
        }],
        { session }
      );

      if (activatedAt && target.role === "member") {
        target.role = getRoleAfterManagerActivation(target.role);
      }
      target.managerType = managerType;
      await target.save({ session });

      created = {
        assignmentId: String(assignment._id),
        accountId: String(target._id),
        startMonth,
        endMonth: normalizedEndMonth,
        block,
        managerType,
        activatedAt,
        status: activatedAt ? "active" : "scheduled",
      };
    });
  } catch (error) {
    if (error?.code === 11000) {
      if (error.keyPattern?.startMonth && error.keyPattern?.block) {
        throw assignmentError(`A Block ${block} manager is already assigned for that month.`, 409);
      }
      if (error.keyPattern?.account) {
        throw assignmentError("This person already has an unsettled manager assignment.", 409);
      }
    }
    throw error;
  } finally {
    await session.endSession();
  }

  return { success: true, assignment: created };
};

export const replaceManagerAssignment = async ({
  assignmentId,
  accountId,
  managerType,
  endMonth,
  replacedBy,
  now = new Date(),
  AccountModel = Account,
  AssignmentModel = ManagerAssignment,
  startSession = () => mongoose.startSession(),
}) => {
  if (!mongoose.isValidObjectId(assignmentId) || !mongoose.isValidObjectId(accountId)) {
    throw assignmentError("Choose a valid manager assignment and person.");
  }

  const currentMonth = getCurrentManagerMonth(now);
  const session = await startSession();
  let replacement;

  try {
    await session.withTransaction(async () => {
      const previous = await AssignmentModel.findOne({
        _id: assignmentId,
        settledAt: null,
      }).session(session).lean();
      if (!previous) throw assignmentError("This open manager assignment was not found.", 404);
      if (previous.startMonth < currentMonth) {
        throw assignmentError("A past-month assignment cannot be replaced.", 409);
      }
      if (String(previous.account) === String(accountId)) {
        throw assignmentError("Choose a different person to replace this manager.");
      }
      const nextManagerType = managerType || previous.managerType || "main";
      if (!["main", "sub"].includes(nextManagerType)) {
        throw assignmentError("Choose Main Manager or Sub Manager.");
      }
      const nextEndMonth = endMonth || previous.endMonth || previous.startMonth;
      if (!isValidManagerMonth(nextEndMonth) || nextEndMonth < previous.startMonth) {
        throw assignmentError("End month must be the start month or a later month.");
      }

      const target = await AccountModel.findOne({
        _id: accountId,
        isDemo: { $ne: true },
      })
        .select(ACCOUNT_FIELDS)
        .populate("user", USER_FIELDS)
        .session(session);
      if (!target || !isEligibleAccount(target)) {
        throw assignmentError("This person is not eligible for manager responsibility.");
      }
      if (target.user && target.user.block !== previous.block) {
        throw assignmentError(`The selected member does not belong to Block ${previous.block}.`);
      }

      const existingForAccount = await AssignmentModel.exists({
        account: target._id,
        settledAt: null,
      }).session(session);
      if (existingForAccount) {
        throw assignmentError("This person already has an unsettled manager assignment.", 409);
      }

      const closed = await AssignmentModel.findOneAndUpdate(
        { _id: previous._id, settledAt: null },
        { $set: { settledAt: now, settledBy: replacedBy, closureReason: "replaced" } },
        { new: true, session }
      ).lean();
      if (!closed) throw assignmentError("This manager assignment has already changed.", 409);

      let activatedAt = null;
      if (previous.startMonth === currentMonth) {
        const earlierOpenAssignment = await AssignmentModel.exists({
          settledAt: null,
          block: previous.block,
          startMonth: { $lte: currentMonth },
          $or: [
            { endMonth: { $gte: currentMonth } },
            { endMonth: null, startMonth: currentMonth },
          ],
        }).session(session);
        const legacyManagers = await getLegacyManagers({
          exceptAccountId: target._id,
          block: previous.block,
          session,
          AccountModel,
          AssignmentModel,
        });
        if (!earlierOpenAssignment && legacyManagers.length === 0) activatedAt = now;
      }

      const [assignment] = await AssignmentModel.create(
        [{
          account: target._id,
          startMonth: previous.startMonth,
          endMonth: nextEndMonth,
          block: previous.block,
          managerType: nextManagerType,
          managerTypeByMonth: getManagerMonthRange(previous.startMonth, nextEndMonth)
            .map((month) => ({ month, managerType: nextManagerType })),
          activatedAt,
          createdBy: replacedBy,
        }],
        { session }
      );

      if (activatedAt && target.role === "member") {
        target.role = getRoleAfterManagerActivation(target.role);
      }
      target.managerType = nextManagerType;
      await target.save({ session });

      replacement = {
        assignmentId: String(assignment._id),
        replacedAssignmentId: String(previous._id),
        accountId: String(target._id),
        startMonth: previous.startMonth,
        endMonth: nextEndMonth,
        block: previous.block,
        managerType: nextManagerType,
        activatedAt,
        status: activatedAt ? "active" : "scheduled",
      };
    });
  } catch (error) {
    if (error?.code === 11000) {
      if (error.keyPattern?.startMonth && error.keyPattern?.block) {
        throw assignmentError("A manager assignment already exists for that month and block.", 409);
      }
      if (error.keyPattern?.account) {
        throw assignmentError("This person already has an unsettled manager assignment.", 409);
      }
    }
    throw error;
  } finally {
    await session.endSession();
  }

  return { success: true, assignment: replacement };
};

export const getManagerManagementData = async (
  now = new Date(),
  { AccountModel = Account, AssignmentModel = ManagerAssignment } = {}
) => {
  await activateDueAssignments(now, { AccountModel, AssignmentModel });
  const currentMonth = getCurrentManagerMonth(now);
  const [accounts, allAssignments, openAssignments] = await Promise.all([
    AccountModel.find({
      isDemo: { $ne: true },
      role: { $in: ACCOUNT_ROLES },
    })
      .select(ACCOUNT_FIELDS)
      .populate("user", USER_FIELDS)
      .sort({ role: 1, loginId: 1 })
      .lean(),
    AssignmentModel.find({})
      .select("account startMonth endMonth block managerType managerTypeByMonth settledAt closureReason")
      .lean(),
    AssignmentModel.find({ settledAt: null })
      .populate({
        path: "account",
        select: ACCOUNT_FIELDS,
        populate: { path: "user", select: USER_FIELDS },
      })
      .sort({ startMonth: 1, createdAt: 1 })
      .lean(),
  ]);

  const allAssignedIds = new Set(allAssignments.map((item) => String(item.account)));
  const assignedIds = new Set(openAssignments.map((item) => String(item.account?._id)));
  const legacyManagers = accounts
    .filter((account) => account.role === "manager" && !allAssignedIds.has(String(account._id)))
    .map((account) => ({
      id: String(account._id),
      blocks: getAccountBlocks(account),
    }));
  const hasLegacyManagerInBlock = (block, exceptAccountId) => legacyManagers.some(
    (manager) => manager.id !== String(exceptAccountId) &&
      (manager.blocks.length === 0 || manager.blocks.includes(block))
  );

  const managers = openAssignments.map((assignment) => {
    const account = assignment.account;
    const hasEarlierOpenAssignment = openAssignments.some((other) => (
      other.block === assignment.block &&
      other.startMonth < assignment.startMonth &&
      (other.endMonth || other.startMonth) >= assignment.startMonth
    ));
    const waitingForSettlement = !assignment.activatedAt && (
      hasEarlierOpenAssignment ||
      hasLegacyManagerInBlock(assignment.block, account?._id)
    );
    const status = waitingForSettlement
      ? "scheduled"
      : getManagerAssignmentStatus({ assignment, currentMonth });
    return {
      ...getPerson(account),
      assignmentId: String(assignment._id),
      startMonth: assignment.startMonth,
      endMonth: assignment.endMonth || assignment.startMonth,
      assignmentBlock: assignment.block,
      managerType: assignment.managerType || "main",
      managerTypeByMonth: assignment.managerTypeByMonth || [],
      activatedAt: assignment.activatedAt,
      status,
      waitingForSettlement,
    };
  });

  for (const account of accounts) {
    if (account.role !== "manager" || allAssignedIds.has(String(account._id))) continue;
    managers.push({
      ...getPerson(account),
      assignmentId: null,
      startMonth: "",
      endMonth: "",
      assignmentBlock: "",
      managerType: account.managerType || "main",
      activatedAt: null,
      status: "active",
      legacy: true,
      waitingForSettlement: false,
    });
  }

  const candidates = accounts.map((account) => {
    const openAssignment = openAssignments.find(
      (assignment) => String(assignment.account?._id) === String(account._id)
    );
    const canStartCurrentMonthByBlock = Object.fromEntries(MANAGER_BLOCKS.map((block) => {
      const hasPriorOpenAssignment = openAssignments.some(
        (assignment) => assignment.block === block &&
          assignment.startMonth <= currentMonth &&
          (assignment.endMonth || assignment.startMonth) >= currentMonth
      );
      const alreadyAssignedThisMonth = allAssignments.some(
        (assignment) => assignment.block === block &&
          assignment.startMonth === currentMonth &&
          assignment.settledAt == null
      );
      return [
        block,
        !hasPriorOpenAssignment &&
          !alreadyAssignedThisMonth &&
          !hasLegacyManagerInBlock(block, account._id),
      ];
    }));

    return {
      ...getPerson(account),
      eligible: isEligibleAccount(account),
      assigned: assignedIds.has(String(account._id)),
      existingAssignmentBlock: openAssignment?.block || "",
      existingAssignmentEndMonth: openAssignment
        ? openAssignment.endMonth || openAssignment.startMonth
        : "",
      existingAssignmentStatus: openAssignment
        ? getManagerAssignmentStatus({ assignment: openAssignment, currentMonth })
        : "",
      canStartCurrentMonthByBlock,
      canStartCurrentMonth: Object.values(canStartCurrentMonthByBlock).some(Boolean),
    };
  });

  return {
    success: true,
    currentMonth,
    managers,
    candidates,
  };
};

export const updateManagerType = async ({
  assignmentId,
  managerType,
  month,
  AccountModel = Account,
  AssignmentModel = ManagerAssignment,
}) => {
  if (!mongoose.isValidObjectId(assignmentId)) {
    throw assignmentError("Choose a valid manager assignment.");
  }
  if (!["main", "sub"].includes(managerType)) {
    throw assignmentError("Choose Main Manager or Sub Manager.");
  }
  let assignment;
  if (month) {
    if (!isValidManagerMonth(month)) throw assignmentError("Choose a valid manager month.");
    const current = await AssignmentModel.findOne({
      _id: assignmentId,
      settledAt: null,
    }).lean();
    if (!current) throw assignmentError("This open manager assignment was not found.", 404);
    if (
      month < current.startMonth ||
      month > (current.endMonth || current.startMonth)
    ) {
      throw assignmentError("The selected month is outside this manager assignment.");
    }
    assignment = await AssignmentModel.findOneAndUpdate(
      { _id: assignmentId, settledAt: null, "managerTypeByMonth.month": month },
      { $set: { "managerTypeByMonth.$.managerType": managerType } },
      { new: true }
    ).lean();
    if (!assignment) {
      assignment = await AssignmentModel.findOneAndUpdate(
        {
          _id: assignmentId,
          settledAt: null,
          "managerTypeByMonth.month": { $ne: month },
        },
        { $push: { managerTypeByMonth: { month, managerType } } },
        { new: true }
      ).lean();
    }
  } else {
    assignment = await AssignmentModel.findOneAndUpdate(
      { _id: assignmentId, settledAt: null },
      { $set: { managerType } },
      { new: true }
    ).lean();
    if (assignment) {
      await AccountModel.updateOne(
        { _id: assignment.account },
        { $set: { managerType } }
      );
    }
  }
  if (!assignment) throw assignmentError("This open manager assignment was not found.", 404);
  return {
    success: true,
    assignment: {
      assignmentId: String(assignment._id),
      accountId: String(assignment.account),
      startMonth: assignment.startMonth,
      month: month || null,
      block: assignment.block,
      managerType,
      status: assignment.activatedAt ? "active" : "scheduled",
    },
  };
};

export const getManagerAssignmentOptions = async ({
  account,
  now = new Date(),
  AccountModel = Account,
  AssignmentModel = ManagerAssignment,
}) => {
  if (account?.role === "admin") {
    return getManagerManagementData(now, { AccountModel, AssignmentModel });
  }
  const block = getAppointingManagerBlock(account);
  const data = await getManagerManagementData(now, { AccountModel, AssignmentModel });
  return {
    ...data,
    authorizedBlock: block,
    managers: data.managers.filter((manager) => (
      manager.assignmentBlock === block || (manager.legacy && manager.block === block)
    )),
    candidates: data.candidates.filter((candidate) => (
      ["member", "manager"].includes(candidate.role) && candidate.block === block
    )),
  };
};
