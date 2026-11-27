/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import ErrorBoundary from "@components/ErrorBoundary";
import { Text } from "@components/Text";
import { classNameFactory } from "@utils/css";
import { GuildMember, RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, Parser } from "@webpack/common";

const cl = classNameFactory("vc-inrole-");

export function showInRoleModal(members: GuildMember[], roleId: string, channelId: string) {
    const RoleModal = ErrorBoundary.wrap((props: RenderModalProps) => (
        <Modal
            {...props}
            size="md"
            title={<>Members of role {Parser.parse(`<@&${roleId}>`, true, { channelId, viewingChannelId: channelId })} ({members.length})</>}
        >
            <div style={{ padding: "13px 20px" }} className={cl("member-list")}>
                {members.length !== 0 ? members.map(member => (
                    <Text key={member.userId} className={cl("modal-member")}>
                        {Parser.parse(`<@${member.userId}>`, true, { channelId, viewingChannelId: channelId })}
                    </Text>
                )) : <Text>Looks like no online cached members with that role were found. Try scrolling down on your member list to cache more users!</Text>}
            </div>
        </Modal>
    ), { noop: false });
    openModal(props => <RoleModal {...props} />);
}
